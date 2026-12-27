#!/usr/bin/env bash
# Test, build and publish the game to https://blocks.mxquant.duckdns.org. Run: deploy/deploy.sh
set -euo pipefail
cd "$(dirname "$0")/.."
npm test
npm run build
rsync -az --delete dist/ oracle:/srv/tarabuilder/
curl -fsS -o /dev/null -w 'live: HTTP %{http_code}\n' https://blocks.mxquant.duckdns.org/
