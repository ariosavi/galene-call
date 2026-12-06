#!/bin/sh
# Rewrite data/config.json from the environment, then start Galene.
# The data directory is a volume, so a config.json copied at image build
# time would stay stale. This runs on every container start.
set -eu

data_dir=${GALENE_DATA_DIR:-/app/data}
groups_dir=${GALENE_GROUPS_DIR:-/app/groups}
http_addr=${GALENE_HTTP_ADDR:-:8443}
galene_bin=${GALENE_BIN:-./galene}

mkdir -p "$data_dir" "$groups_dir"

if [ -n "${GALENE_PROXY_URL:-}" ]; then
	proxy_url=$GALENE_PROXY_URL
elif [ -n "${PUBLIC_ORIGIN:-}" ]; then
	# PUBLIC_ORIGIN is the site origin (no path). The app reaches Galene at /galene/.
	origin=$(printf '%s' "$PUBLIC_ORIGIN" | sed 's:/*$::')
	proxy_url="${origin}/galene/"
else
	proxy_url=http://localhost/galene/
fi

escaped=$(printf '%s' "$proxy_url" | sed 's/\\/\\\\/g; s/"/\\"/g')
cat > "$data_dir/config.json" <<EOF
{
  "writableGroups": true,
  "proxyURL": "${escaped}"
}
EOF

# "auto" (Galene's default) listens on TCP and UDP 1194.
# An empty value disables the built-in TURN server.
# A value such as 203.0.113.1:1194 listens on 1194 and advertises that address.
turn_addr=${GALENE_TURN_ADDRESS-auto}

# One UDP port for RTP, published as 8443/udp. Galene's default is every
# ephemeral port, which Docker cannot publish. Override with GALENE_UDP_RANGE.
udp_range=${GALENE_UDP_RANGE:-8443}

exec "$galene_bin" \
	-http "$http_addr" \
	-insecure \
	-turn "$turn_addr" \
	-udp-range "$udp_range" \
	-data "$data_dir/" \
	-groups "$groups_dir/"
