#!/bin/sh
set -eu

# 1. Generate runtime /env-config.js so one Docker image works in any environment
HTML_DIR="/usr/share/nginx/html"
ESC_URL=$(printf '%s' "${VITE_SUPABASE_URL:-}" | sed 's/\\/\\\\/g; s/"/\\"/g')
ESC_KEY=$(printf '%s' "${VITE_SUPABASE_ANON_KEY:-}" | sed 's/\\/\\\\/g; s/"/\\"/g')

cat > "${HTML_DIR}/env-config.js" <<EOF
window.__ENV__ = {
  VITE_SUPABASE_URL: "${ESC_URL}",
  VITE_SUPABASE_ANON_KEY: "${ESC_KEY}"
};
EOF

# 2. Ensure TLS certificate exists for HTTPS mobile QR camera access on LAN/any device
CERT_DIR="/etc/nginx/certs"
mkdir -p "${CERT_DIR}"

if [ ! -f "${CERT_DIR}/server.crt" ] || [ ! -f "${CERT_DIR}/server.key" ]; then
  SAN_ENTRIES="DNS:localhost,IP:127.0.0.1"
  if [ -n "${SSL_HOST:-}" ]; then
    case "${SSL_HOST}" in
      *[!0-9.]*) SAN_ENTRIES="${SAN_ENTRIES},DNS:${SSL_HOST}" ;;
      *)         SAN_ENTRIES="${SAN_ENTRIES},IP:${SSL_HOST}" ;;
    esac
  fi

  echo "[RIDEX] Generating self-signed TLS certificate (SAN: ${SAN_ENTRIES}) for HTTPS camera support..."
  openssl req -x509 -nodes -days 365 -newkey rsa:2048 \
    -keyout "${CERT_DIR}/server.key" \
    -out "${CERT_DIR}/server.crt" \
    -subj "/CN=RIDEX BITM Campus/O=BITM Ballari" \
    -addext "subjectAltName=${SAN_ENTRIES}" >/dev/null 2>&1
fi

exec nginx -g "daemon off;"
