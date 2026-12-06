FROM golang:1.22-alpine AS builder

RUN apk add --no-cache git

WORKDIR /src
RUN git clone --depth=1 https://github.com/jech/galene.git .

RUN CGO_ENABLED=0 go build -ldflags='-s -w' -o /galene .

FROM alpine:latest

RUN apk add --no-cache ca-certificates

WORKDIR /app

COPY --from=builder /galene /app/galene
COPY --from=builder /src/static /app/static
COPY --from=builder /src/data /app/data

# Create groups directory (can be overridden by volume)
RUN mkdir -p /app/groups /app/data

EXPOSE 8443

CMD ["./galene", "-http", ":8443"]
