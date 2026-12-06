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
COPY entrypoint.sh /app/entrypoint.sh

RUN chmod +x /app/entrypoint.sh \
	&& mkdir -p /app/groups /app/data

EXPOSE 8443/tcp
EXPOSE 8443/udp
EXPOSE 1194/tcp
EXPOSE 1194/udp

ENTRYPOINT ["/app/entrypoint.sh"]
