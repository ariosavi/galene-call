FROM golang:1.22-alpine AS builder
WORKDIR /app

# Copy module definition
COPY go.mod ./

# Force download and generate go.sum if missing
RUN go mod download
RUN go mod tidy

COPY . .
RUN CGO_ENABLED=0 go build -o server .

FROM alpine:latest
WORKDIR /app
COPY --from=builder /app/server .
EXPOSE 8080
CMD ["./server"]
