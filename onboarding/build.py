"""Package a portable local wizard without copying any account configuration into the shared file."""
from pathlib import Path
import base64,io,json,os,re,sys,zipfile
here=Path(__file__).resolve().parent
root=here.parent
out=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else here/'dist'
out.mkdir(exist_ok=True)
def encode(data):
    return base64.b64encode(data).decode('ascii')
pkg=json.loads((root/'package.json').read_text())
commit=os.environ.get('GITHUB_SHA','')
if commit and not re.fullmatch('[a-f0-9]{40}',commit):
    raise ValueError('Invalid GitHub revision')
release=pkg['version'] + ('-' + commit[:12] if commit else ' (local build)')
layout=(here/'wizard.html').read_text().replace('@@RELEASE@@',release)
for key,val in {
    'ICON':encode((root/'touch.png').read_bytes()),
    'FONT':encode((root/'vendor/font.woff2').read_bytes()),
    'ICONS':(root/'vendor/icons.js').read_text(),
    'QRS':'/*'+(here/'LICENSE.qrcode').read_text()+'*/\n'+(here/'qrcode.js').read_text(),
    'SCRIPT':(here/'wizard.js').read_text()
}.items():
    layout=layout.replace('@@'+key+'@@',val)
assert layout.count('__FINMAP_SITE__')==layout.count('@@ARCHIVE@@')==1
shared=io.BytesIO()
with zipfile.ZipFile(shared,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=9) as z:
    for path in ['SECURITY.md','categories.js','insights.js','spending.js','weekly.js','outlook.js','docs/app.js','index.html','docs/ledger.js','docs/connections.js','touch.png','icon.png','docs/style.css','app.webmanifest','package-lock.json',
        'cloud/interface.js','cloud/interface.test.mjs','cloud/access.js','cloud/auth.js','cloud/banks.js','cloud/build.mjs','cloud/headers','cloud/schema.sql','cloud/store.js','cloud/worker.js','cloud/plaid-setup.js','cloud/worker.test.mjs','cloud/updates.js','cloud/updates.test.mjs','cloud/limits.test.mjs',
        'vendor/font.woff2','vendor/icons.js','vendor/lucide@0.468.0.LICENSE','vendor/manrope.LICENSE','vendor/papa.js','vendor/papaparse@5.5.3.LICENSE','vendor/pdf.mjs','vendor/pdf.worker.mjs','vendor/pdfjs-dist@4.10.38.LICENSE']:
        z.write(root/path,'FINMAP/'+path)
    if commit: pkg['revision']=commit[:12]
    pkg['scripts']={'build':'node cloud/build.mjs','setup':'node setup.mjs','test':'node --test cloud/*.test.mjs'}
    z.writestr('FINMAP/package.json',json.dumps(pkg,indent=2))
    for name in ['Install on Mac.command','Update on Mac.command','setup.mjs','HELP.txt']:
        z.write(here/name,'FINMAP/'+name)
    z.writestr('FINMAP/Install on Windows.cmd',(here/'Install on Windows.cmd').read_text().replace('\n','\r\n'))
    z.writestr('FINMAP/Update on Windows.cmd',(here/'Update on Windows.cmd').read_text().replace('\n','\r\n'))
    z.writestr('FINMAP/.gitignore','node_modules/\ndist/\n.wrangler/\n.env*\n.dev.vars*\n.owner*\nwrangler.toml\nContinue on iPhone.html\n')
    z.writestr('FINMAP/phone.template',layout.replace('@@ARCHIVE@@',''))
# Use fixed timestamps, order and file modes for repeatable release verification.
canonical=io.BytesIO()
with zipfile.ZipFile(shared) as src, zipfile.ZipFile(canonical,'w') as dst:
    for name in sorted(src.namelist()):
        meta=zipfile.ZipInfo(name)
        meta.create_system=3
        meta.external_attr=(0o100755 if name.endswith('.command') else 0o100644)<<16
        dst.writestr(meta,src.read(name),compress_type=zipfile.ZIP_DEFLATED,compresslevel=9)
layout=layout.replace('@@ARCHIVE@@',encode(canonical.getvalue()))
(out/'FINMAP Setup.html').write_text(layout.replace('__FINMAP_SITE__',''))
