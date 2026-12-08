FROM node:22-bookworm-slim
WORKDIR /app
ENV PUPPETEER_SKIP_DOWNLOAD=true PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium
RUN apt-get update && apt-get install -y --no-install-recommends chromium ca-certificates fonts-liberation ffmpeg git && rm -rf /var/lib/apt/lists/*
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY server.mjs media-cache.mjs media-cache.test.mjs commercial-flow.mjs commercial-flow.test.mjs commercial-runner.mjs commercial-runner.test.mjs ./
RUN node --check server.mjs && node --check commercial-runner.mjs && node --test media-cache.test.mjs commercial-flow.test.mjs commercial-runner.test.mjs && mkdir -p /data && chown -R node:node /app /data
USER node
ENV NODE_ENV=production PORT=3001 DATA_DIR=/data
EXPOSE 3001
CMD ["node","server.mjs"]
