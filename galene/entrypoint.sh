#!/bin/sh
# Keep the verified media command (-http :8443 -insecure -udp-range 8443)
# and optionally turn on Galene's built-in TURN server.
# See docs/media.md.
set -eu

DATA_DIR=/app/data
mkdir -p "$DATA_DIR" /app/groups

PROXY_URL="${GALENE_PROXY_URL:-http://localhost/galene/}"
case "$PROXY_URL" in
  *\"*|*\\*)
    echo "galene: GALENE_PROXY_URL must not contain quotes or backslashes" >&2
    exit 1
    ;;
esac

cat > "$DATA_DIR/config.json" <<EOF
{
  "writableGroups": true,
  "proxyURL": "${PROXY_URL}"
}
EOF

UDP_RANGE="${GALENE_UDP_RANGE:-8443}"

# GALENE_TURN:
#   unset     do not override Galene's default (-turn auto). Inside Docker
#             that finds no public IPv4 and leaves TURN off, which is what
#             same-machine calls use.
#   off       -turn ""
#   auto      :1194 if GALENE_PUBLIC_IP is unset, else <ip>:1194
#   host:port advertise this address (listen on 0.0.0.0)
TURN_FLAG=""
TURN_ADDR=""
if [ "${GALENE_TURN:-}" = "off" ] || [ "${GALENE_TURN:-}" = "disable" ]; then
  TURN_FLAG="-turn"
  TURN_ADDR=""
elif [ -n "${GALENE_TURN:-}" ] && [ "${GALENE_TURN}" != "auto" ]; then
  TURN_FLAG="-turn"
  TURN_ADDR="$GALENE_TURN"
elif [ "${GALENE_TURN:-}" = "auto" ] || [ -n "${GALENE_PUBLIC_IP:-}" ]; then
  TURN_FLAG="-turn"
  if [ -n "${GALENE_PUBLIC_IP:-}" ]; then
    TURN_ADDR="${GALENE_PUBLIC_IP}:1194"
  else
    echo "galene: GALENE_TURN=auto without GALENE_PUBLIC_IP; listening on :1194" >&2
    echo "galene: TURN starts only when a public IPv4 is on an interface." >&2
    TURN_ADDR=":1194"
  fi
fi

if [ -n "$TURN_FLAG" ]; then
  echo "galene: proxyURL ${PROXY_URL}, udp-range ${UDP_RANGE}, turn ${TURN_ADDR:-off}"
else
  echo "galene: proxyURL ${PROXY_URL}, udp-range ${UDP_RANGE}, turn default"
fi

if [ -n "$TURN_FLAG" ]; then
  exec ./galene -http :8443 -insecure -udp-range "$UDP_RANGE" -turn "$TURN_ADDR"
fi
exec ./galene -http :8443 -insecure -udp-range "$UDP_RANGE"
