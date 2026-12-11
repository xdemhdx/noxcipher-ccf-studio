#!/usr/bin/env bash
# Install the CCF Studio systemd units for this checkout and the current user.
# Usage: sudo -E ./deploy/install-services.sh   (or run as the app user with sudo available)
set -euo pipefail
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_USER="${SUDO_USER:-$(id -un)}"
NODE_BIN="$(command -v node)"
for unit in ccf-studio-proxy ccf-studio-web; do
  sed -e "s#__USER__#${APP_USER}#g" -e "s#__APP_DIR__#${APP_DIR}#g" -e "s#/usr/bin/node#${NODE_BIN}#g" \
    "${APP_DIR}/deploy/systemd/${unit}.service" | sudo tee "/etc/systemd/system/${unit}.service" >/dev/null
done
sudo systemctl daemon-reload
sudo systemctl enable --now ccf-studio-proxy ccf-studio-web
systemctl --no-pager --lines=0 status ccf-studio-proxy ccf-studio-web
