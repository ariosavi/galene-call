FROM golang:1.22-alpine AS builder
WORKDIR /app

# Copy all source first so tidy can see imports
COPY . .

# Generate go.sum and download modules
RUN go mod tidy
RUN go mod download

RUN CGO_ENABLED=0 go build -o server .

FROM alpine:latest
WORKDIR /app
COPY --from=builder /app/server .
EXPOSE 8080
CMD ["./server"]
