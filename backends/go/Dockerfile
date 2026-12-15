FROM golang:1.22-alpine AS builder
WORKDIR /app
COPY go.mod ./
COPY *.go ./
RUN go mod tidy && CGO_ENABLED=0 go build -o flatledger-server .

FROM alpine:3.20
WORKDIR /app
COPY --from=builder /app/flatledger-server /app/flatledger-server
EXPOSE 8080
CMD ["/app/flatledger-server"]
