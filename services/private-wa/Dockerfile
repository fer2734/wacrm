FROM node:22-bookworm-slim
WORKDIR /app
ENV PUPPETEER_SKIP_DOWNLOAD=true PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium
RUN apt-get update && apt-get install -y --no-install-recommends chromium ca-certificates fonts-liberation ffmpeg git && rm -rf /var/lib/apt/lists/*
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY server.mjs media-cache.mjs media-cache.test.mjs commercial-flow.mjs commercial-flow.test.mjs vehicle-intake.mjs commercial-runner.mjs commercial-runner.test.mjs sync-queue.mjs sync-queue.test.mjs callback-queue.mjs callback-queue.test.mjs memory-guard.mjs memory-guard.test.mjs ./
RUN node --check server.mjs && node --check commercial-runner.mjs && node --test media-cache.test.mjs commercial-flow.test.mjs commercial-runner.test.mjs sync-queue.test.mjs callback-queue.test.mjs memory-guard.test.mjs && mkdir -p /data && chown -R node:node /app /data
USER node
ENV NODE_ENV=production PORT=3001 DATA_DIR=/data
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=8s --start-period=120s --retries=3 CMD node -e "fetch('http://127.0.0.1:3001/health',{signal:AbortSignal.timeout(5000)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node","server.mjs"]
