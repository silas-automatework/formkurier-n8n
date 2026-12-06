#!/usr/bin/env bash
set -euo pipefail

BILD="n8nio/n8n:${N8N_VERSION:-latest}"
WURZEL="$(cd "$(dirname "$0")/.." && pwd)"
LAUF="${LAUF:-$WURZEL/.lauf}"
GEHEIMNIS="whsec_$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')"
PORT=5678
SCHLUESSEL="$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')"

rm -rf "$LAUF" && mkdir -p "$LAUF/daten" "$LAUF/mails" "$LAUF/mitm"
chmod 777 "$LAUF/daten"

node "$WURZEL/test/vorbereiten.mjs" "$LAUF/vorbereitet" "$GEHEIMNIS" 127.0.0.1 2525 >/dev/null

ATTRAPPE_PROTOKOLL="$LAUF/anfragen.jsonl" mitmdump -q --listen-host 127.0.0.1 -p 8089 --set confdir="$LAUF/mitm" -s "$WURZEL/test/attrappe.py" &
python3 -m aiosmtpd -n -l 127.0.0.1:2525 -c aiosmtpd.handlers.Mailbox "$LAUF/mails/box" &
trap 'docker rm -f fk-n8n >/dev/null 2>&1 || true; kill $(jobs -p) 2>/dev/null || true' EXIT
timeout 30 bash -c "until [ -s '$LAUF/mitm/mitmproxy-ca-cert.pem' ]; do sleep 1; done"

n8n() {
  docker run --rm --network host -u "$(id -u)" -e HOME=/daten -e N8N_USER_FOLDER=/daten -e N8N_ENCRYPTION_KEY="$SCHLUESSEL" \
    -v "$LAUF/daten:/daten" -v "$LAUF/vorbereitet:/vorlagen:ro" --entrypoint n8n "$BILD" "$@"
}
starten() {
  docker run -d --name fk-n8n --network host -u "$(id -u)" \
    -e HOME=/daten -e N8N_USER_FOLDER=/daten -e N8N_ENCRYPTION_KEY="$SCHLUESSEL" -e N8N_PORT=$PORT -e N8N_DIAGNOSTICS_ENABLED=false \
    -e HTTPS_PROXY=http://127.0.0.1:8089 -e HTTP_PROXY=http://127.0.0.1:8089 -e NO_PROXY=localhost,127.0.0.1 \
    -e NODE_EXTRA_CA_CERTS=/mitm/mitmproxy-ca-cert.pem \
    -v "$LAUF/daten:/daten" -v "$LAUF/mitm:/mitm:ro" --entrypoint n8n "$BILD" start >/dev/null
  timeout 180 bash -c "until curl -sf http://127.0.0.1:$PORT/healthz/readiness >/dev/null; do sleep 2; done"
}
starten
docker stop fk-n8n >/dev/null && docker rm fk-n8n >/dev/null
n8n import:credentials --input /vorlagen/zugaenge.json
n8n import:workflow --separate --input /vorlagen/workflows
for id in fkTestMail000001 fkTestHubspot001 fkTestSheets0001; do n8n publish:workflow --id "$id"; done

starten
sleep 5
docker exec fk-n8n n8n --version

N8N_URL="http://127.0.0.1:$PORT" FK_GEHEIMNIS="$GEHEIMNIS" ATTRAPPE_PROTOKOLL="$LAUF/anfragen.jsonl" POSTFACH="$LAUF/mails/box" \
  node "$WURZEL/test/pruefen.mjs" || { docker logs --tail 80 fk-n8n; exit 1; }
