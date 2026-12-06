FROM golang:1.24-alpine AS builder

RUN apk add --no-cache git

WORKDIR /src
RUN git clone --depth=1 https://github.com/jech/galene.git .

RUN CGO_ENABLED=0 go build -ldflags='-s -w' -o /galene .

FROM alpine:latest

RUN apk add --no-cache ca-certificates

WORKDIR /app

COPY --from=builder /galene /app/galene
COPY --from=builder /src/static /app/static
COPY config.json /app/data/config.json
COPY entrypoint.sh /app/entrypoint.sh

RUN chmod +x /app/entrypoint.sh \
    && mkdir -p /app/groups /app/data

EXPOSE 8443/tcp 8443/udp 1194/tcp 1194/udp

# Default (no GALENE_PUBLIC_IP) is still:
#   ./galene -http :8443 -insecure -udp-range 8443
# Set GALENE_PUBLIC_IP to also pass -turn <ip>:1194. See docs/media.md.
ENTRYPOINT ["/app/entrypoint.sh"]
