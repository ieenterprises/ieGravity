# Stage 1: Build the Linux craft-anything-cli binary from the Rust workspace
FROM rust:bookworm AS cli-builder

RUN apt-get update && apt-get install -y --no-install-recommends \
    pkg-config \
    libssl-dev \
    libsqlite3-dev \
    clang \
    && rm -rf /var/lib/apt/lists/*

# Ensure Rust >= 1.97 (required by Cargo.toml)
RUN rustup update stable && rustup default stable

WORKDIR /src
COPY craft-anything-main ./craft-anything-main

WORKDIR /src/craft-anything-main
RUN cargo build --release -p craft-anything-cli


# Stage 2: Lightweight Node.js runtime for ieGravity Web Studio
FROM node:20-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    git \
    python3 \
    python3-pip \
    python3-venv \
    curl \
    bash \
    chromium \
    libsqlite3-0 \
    postgresql-client \
    && rm -rf /var/lib/apt/lists/*

# Install uv / uvx for MCP plugins (comfy-mcp, trellis-mcp, blender-mcp, etc.)
COPY --from=ghcr.io/astral-sh/uv:latest /uv /uvx /usr/local/bin/

# Install Linux CLI binary
COPY --from=cli-builder /src/craft-anything-main/target/release/craft-anything-cli /usr/local/bin/craft-anything-cli
RUN chmod +x /usr/local/bin/craft-anything-cli

# Copy ieGravity Web Studio
WORKDIR /app
COPY web-studio ./

# Persistent storage & server environment
ENV NODE_ENV=production \
    PORT=8780 \
    HOST=0.0.0.0 \
    DATA_DIR=/data \
    CLI_PATH=/usr/local/bin/craft-anything-cli

RUN mkdir -p /data/projects /data/skills /data/uploads /data/config /data/local-share

VOLUME ["/data"]
EXPOSE 8780

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD curl -fsS http://127.0.0.1:${PORT}/api/health || exit 1

CMD ["node", "server.mjs"]
