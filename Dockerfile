FROM oven/bun:1.3.14-debian
# yt-dlp is the fallback when YouTube changes its caption endpoint.
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl \
 && curl -fsSL "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux$([ "$(uname -m)" = aarch64 ] && echo _aarch64)" -o /usr/local/bin/yt-dlp \
 && chmod +x /usr/local/bin/yt-dlp && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production
COPY . .
RUN chmod +x src/cli.ts && ln -s /app/src/cli.ts /usr/local/bin/kap && mkdir -p /data
ENV KAP_DB=/data/kap.db KAP_WIKI=/data/wiki KAP_HOST=0.0.0.0 KAP_PORT=8080
EXPOSE 8080
# The reader. It shows a dig as it grows.
CMD ["kap", "open"]
