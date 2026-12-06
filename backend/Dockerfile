FROM golang:1.22-alpine AS builder
WORKDIR /app

# Copy module files first
COPY go.mod ./
COPY go.sum* ./

# Download dependencies and tidy if needed
RUN go mod download || true
RUN go mod tidy || true

COPY . .
RUN CGO_ENABLED=0 go build -o server .

FROM alpine:latest
WORKDIR /app
COPY --from=builder /app/server .
EXPOSE 8080
CMD ["./server"]
