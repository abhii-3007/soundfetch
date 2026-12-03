FROM node:24-bookworm-slim AS build
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends gcc libc6-dev libseccomp-dev linux-libc-dev openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY infra/media-sandbox.c /tmp/media-sandbox.c
RUN gcc -O2 -Wall -Wextra -o /usr/local/bin/media-sandbox /tmp/media-sandbox.c -lseccomp
RUN npm install -g pnpm@10.34.9
COPY . .
RUN pnpm install --frozen-lockfile && pnpm --filter @soundfetch/worker... build

FROM node:24-bookworm-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg libseccomp2 openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=build /usr/local/bin/media-sandbox /usr/local/bin/media-sandbox
COPY --from=build /app /app
USER node
ENV NODE_ENV=production FFMPEG_PATH=/usr/bin/ffmpeg FFPROBE_PATH=/usr/bin/ffprobe MEDIA_LAUNCHER=/usr/local/bin/media-sandbox
CMD ["node", "apps/worker/dist/worker.js"]
