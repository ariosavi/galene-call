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

RUN mkdir -p /app/groups /app/data

EXPOSE 8443

# -udp-range with a single port multiplexes media onto 8443/udp so the
# published port is enough. Without it Galene uses ephemeral UDP ports.
CMD ["./galene", "-http", ":8443", "-insecure", "-udp-range", "8443"]
