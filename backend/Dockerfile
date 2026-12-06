FROM golang:1.22-alpine AS builder
WORKDIR /app

COPY . .

RUN go mod tidy
RUN go mod download

RUN CGO_ENABLED=0 go build -o server .

FROM alpine:latest
WORKDIR /app

RUN mkdir -p /app/data

COPY --from=builder /app/server .

EXPOSE 8080
CMD ["./server"]
