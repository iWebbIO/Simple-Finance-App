FROM rust:1.82-slim AS builder
WORKDIR /app
COPY Cargo.toml ./
COPY src ./src
RUN cargo build --release

FROM debian:bookworm-slim
WORKDIR /app
COPY --from=builder /app/target/release/flatledger-server /app/flatledger-server
EXPOSE 8080
CMD ["/app/flatledger-server"]
