#!/bin/zsh
cd "${0:A:h}" || exit 1
export PATH="/usr/local/bin:/opt/homebrew/bin:$PATH"
function finmap_install() {
  if [[ -e wrangler.toml || -e .owner-backup.json ]]; then
    echo 'Already configured. Use your original site or open Continue on iPhone.html. Do not reinstall.'
    return 1
  fi
  if ! command -v npm >/dev/null || ! node -e 'process.exit(+process.versions.node.split(".")[0]<24?1:0)' ; then
    echo "Install Node.js 24 LTS with npm, then reopen this file."
    return 1
  fi
  echo "Preparing the FINMAP updater. Sign in to Cloudflare if prompted."
  npm ci --ignore-scripts --no-fund --no-audit && node setup.mjs --update
}
finmap_install || echo "Setup stopped. Keep this folder. See HELP.txt before trying again."
read -r "?Press Return to close this window."
