"""Check the exact HTML and test a clean extraction before publishing it."""
import base64
import io
import json
import os
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory
import zipfile

root = Path(__file__).resolve().parents[1]
html = (root / 'onboarding/dist/FINMAP Setup.html').read_bytes()
version = json.loads((root / 'package.json').read_text())['version']


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def check_public(data):
    # Defense in depth in addition to build.py's explicit source file list.
    require(not re.search(
        rb'-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----|github_pat_[a-zA-Z0-9_]{40,}|'
        rb'gh[pousr]_[a-zA-Z0-9]{30,}|access-(?:production|sandbox)-[a-zA-Z0-9-]{12,}|'
        rb'(?:PLAID_SECRET|PLAID_CLIENT_ID|DATA_KEY|SETUP_HASH|CLOUDFLARE_API_TOKEN)'
        rb"""["']?\s*[:=]\s*["']?[A-Za-z0-9_-]{20,}""", data, re.I),
        'Potential credential in setup package. Inspect the source privately.')


require(re.fullmatch(r'\d+\.\d+\.\d+', version), 'Unexpected version')
require(f'finmap_version: "{version}"' in (root / 'docs/_config.yml').read_text(),
        'Match the interface and installer versions')
require(b'const preset = "";' in html and b'__FINMAP_SITE__' not in html,
        'Installer must have a blank site address')
commit = os.environ.get('GITHUB_SHA', '')
build = version + ('-' + commit[:12] if commit else ' (local build)')
require(f'FINMAP Setup v{build}</p>'.encode() in html, 'Missing or incorrect setup release ID')
check_public(html)
parts = re.findall(rb'<script id="archive"[^>]*>([^<]+)</script>', html)
require(len(parts) == 1, 'Expected one embedded ZIP')
archive = io.BytesIO(base64.b64decode(parts[0], validate=True))
with TemporaryDirectory() as folder, zipfile.ZipFile(archive) as z:
    require(z.testzip() is None, 'Invalid archive')
    require(len(z.namelist()) == len(set(z.namelist())), 'Duplicate ZIP paths')
    for name in z.namelist():
        path = Path(name)
        require(name.startswith('FINMAP/') and '..' not in path.parts and
                '\\' not in name and not any(p.startswith('.') and p != '.gitignore'
                for p in path.parts) and not path.name.startswith('wrangler.') and
                path.suffix.lower() not in {'.csv', '.pdf', '.sqlite', '.db', '.pem', '.key'},
                'Unexpected installer file')
        check_public(z.read(name))
    for file in ['Install on Mac.command', 'Install on Windows.cmd', 'HELP.txt',
                 'Update on Mac.command', 'Update on Windows.cmd', 'setup.mjs', 'phone.template', 'cloud/schema.sql', 'cloud/worker.js']:
        require(z.getinfo('FINMAP/' + file).file_size > 0, 'Missing installation file')
    require(z.getinfo('FINMAP/Install on Mac.command').external_attr >> 16 & 0o100,
            'Mac launcher must be executable')
    require(z.getinfo('FINMAP/Update on Mac.command').external_attr >> 16 & 0o100,
            'Mac updater must be executable')
    for platform in ['Mac.command','Windows.cmd']:
        launcher=z.read('FINMAP/Update on '+platform)
        require(b'node setup.mjs --update' in launcher and b'--ignore-scripts' in launcher,
                'Update launcher must select update mode')
    require(b'Update existing FINMAP' in html and b'Repair &amp; recovery' in html,
            'Missing update or recovery instructions')
    require(not (root/'docs/interface.json').exists(), 'Do not publish executable interface bundles')
    z.extractall(folder)
    app = Path(folder) / 'FINMAP'
    require(json.loads((app / 'package.json').read_text())['version'] == version,
            'Incorrect packaged version')
    for cmd in (['node', '--check', 'setup.mjs'],
                ['npm', 'ci', '--ignore-scripts', '--no-audit', '--no-fund'],
                ['npm', 'test'], ['npm', 'run', 'build']):
        subprocess.run(cmd, cwd=app, check=True)
    require((app / 'dist/index.html').is_file(), 'No app built')
    if commit:
        require(json.loads((app/'dist/version.json').read_text())['release']==build,
                'Installed version differs from setup')
    for name in ['index.html','app.js','connections.js','insights.js','spending.js','weekly.js','outlook.js']:
        require(not re.search(r'\son[a-z]+="', (app/'dist'/name).read_text()), 'Inline script handler')
    require("script-src 'self';" in (app/'dist/_headers').read_text(), 'Check app script policy')
print('Verified generic installer', version)
