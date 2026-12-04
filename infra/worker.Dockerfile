FROM node:24.23.0-trixie-slim@sha256:83079001d4ca6bf276035aa1c7b819b9542fc87a858a4fdc52ccc014bbf92143 AS build
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends \
    gcc libc6-dev libseccomp-dev linux-libc-dev openssl ca-certificates libmp3lame-dev make pkg-config xz-utils \
    && rm -rf /var/lib/apt/lists/*
COPY infra/media-sandbox.c /tmp/media-sandbox.c
RUN gcc -O2 -Wall -Wextra -o /usr/local/bin/media-sandbox /tmp/media-sandbox.c -lseccomp
# Verified with the FFmpeg release signing key before recording this checksum.
ADD --checksum=sha256:1a4d394ae63d190a526cd052eb4415c156b5c5e2df37efab41a7de0b8fde2433 https://ffmpeg.org/releases/ffmpeg-9.1.tar.xz /tmp/ffmpeg.tar.xz
RUN tar -xJf /tmp/ffmpeg.tar.xz -C /tmp && cd /tmp/ffmpeg-9.1 \
    && ./configure --prefix=/usr --disable-everything --disable-autodetect --disable-network \
      --disable-doc --disable-debug --disable-x86asm --disable-ffplay --disable-avdevice \
      --enable-libmp3lame --enable-decoder='mp3,mp3float,pcm_*' --enable-encoder=libmp3lame,pcm_s16le \
      --enable-parser=mpegaudio --enable-demuxer=wav,mp3 --enable-muxer=mp3,null \
      --enable-filter=aresample,aformat,anull --enable-protocol=file,pipe \
    && make -j2 ffmpeg ffprobe
RUN npm install -g --ignore-scripts pnpm@10.34.9
COPY . .
RUN pnpm install --frozen-lockfile && pnpm --filter @soundfetch/worker... build \
    && pnpm --filter @soundfetch/worker deploy --legacy --prod /runtime

FROM debian:trixie-slim@sha256:8aa5a7bf5a1955bddbe7d74fcdd0b91ab30e74362a8b73af672b0481b35b44a0
WORKDIR /app
RUN apt-get update && apt-get upgrade -y \
    && apt-get install -y --no-install-recommends libmp3lame0 libseccomp2 openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*
COPY --from=build /usr/local/bin/node /usr/local/bin/node
COPY --from=build /tmp/ffmpeg-9.1/ffmpeg /tmp/ffmpeg-9.1/ffprobe /usr/bin/
COPY --from=build /tmp/ffmpeg-9.1/COPYING.LGPLv2.1 /usr/share/doc/soundfetch-ffmpeg/COPYING
COPY --from=build /usr/local/bin/media-sandbox /usr/local/bin/media-sandbox
COPY --from=build /runtime /app
USER 1000:1000
ENV NODE_ENV=production FFMPEG_PATH=/usr/bin/ffmpeg FFPROBE_PATH=/usr/bin/ffprobe MEDIA_LAUNCHER=/usr/local/bin/media-sandbox
CMD ["node", "dist/worker.js"]
