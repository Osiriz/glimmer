# syntax=docker/dockerfile:1
# The Docker variant of Glimmer. Build from the root of the repository:
#   docker build -f server/docker/Dockerfile -t glimmer:local .
# or with docker compose from server/docker/ (compose.yaml).

# --- The base of every stage, pinned to one build; Dependabot proposes newer ones --------------------
FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS base

# --- Build: the Electron package's tools and shared code, then the server bundle -------------------
FROM base AS build
WORKDIR /src
# The Electron package provides TypeScript, esbuild and zod; its Electron binary is not needed.
COPY package.json package-lock.json ./
RUN ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm ci --no-audit --no-fund
COPY server/package.json server/package-lock.json server/
RUN cd server && npm ci --no-audit --no-fund
COPY tsconfig.json LICENSE COPYRIGHT ./
COPY scripts/source-pages.mjs scripts/third-party-notices.mjs ./scripts/
COPY src ./src
COPY server ./server
# The tests are not in the build context, so only the source config is type-checked here.
RUN cd server && npx tsc -p tsconfig.json --noEmit && node scripts/build.mjs --production

# Free fonts for the Windows names in the card CSS (both OFL). Not in Debian 12.
# The release archives hold no licence text, so it comes from the same tag of the repository.
# The files are checked against their SHA-256 (taken on 2026-12-20): a replaced release file stops the build.
# A new version needs its new checksum here.
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl unzip \
 && curl -fsSL -o /tmp/selawik.zip https://github.com/microsoft/Selawik/releases/download/1.01/Selawik_Release.zip \
 && curl -fsSL -o /tmp/cascadia.zip https://github.com/microsoft/cascadia-code/releases/download/v2407.24/CascadiaCode-2407.24.zip \
 && curl -fsSL -o /tmp/selawik-license.txt https://raw.githubusercontent.com/microsoft/Selawik/1.01/LICENSE.txt \
 && curl -fsSL -o /tmp/cascadia-license.txt https://raw.githubusercontent.com/microsoft/cascadia-code/v2407.24/LICENSE \
 && printf '%s\n' \
      '3f62c51e05e3b5a1e6241cf92a371f0be2ea1183aa87b30718bbd40832a8d423  /tmp/selawik.zip' \
      'e67a68ee3386db63f48b9054bd196ea752bc6a4ebb4df35adce6733da50c8474  /tmp/cascadia.zip' \
      '77b7c2506d4efb22e09c8ccf10159f4956eab3ef7c007fef95de136bcf45300c  /tmp/selawik-license.txt' \
      '51882cd3cdba4e16f220f44ddb08a635c38c44ea6e0975db2574f4be6f958238  /tmp/cascadia-license.txt' \
    | sha256sum -c - \
 && mkdir -p /fonts \
 && unzip -j /tmp/selawik.zip '*.ttf' -d /fonts \
 && unzip -j /tmp/cascadia.zip ttf/CascadiaMono.ttf ttf/CascadiaMonoItalic.ttf -d /fonts \
 && cp /tmp/selawik-license.txt /tmp/cascadia-license.txt /fonts/

# --- Runtime: Node, the three runtime dependencies, Chromium headless shell, fonts -----------------
FROM base AS runtime
ENV NODE_ENV=production \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
WORKDIR /app
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund \
 && npx playwright-core install --with-deps --only-shell chromium \
 && apt-get update && apt-get install -y --no-install-recommends fontconfig fonts-crosextra-caladea tzdata \
 && rm -rf /var/lib/apt/lists/* /root/.npm
COPY --from=build /fonts/ /usr/share/fonts/truetype/glimmer/
COPY server/docker/fonts.conf /etc/fonts/local.conf
# A non-root user; the data folder is private to it.
RUN fc-cache -f \
 && useradd --uid 10001 --user-group --groups dialout --no-create-home --shell /usr/sbin/nologin glimmer \
 && mkdir -m 0700 /data && chown 10001:10001 /data
COPY --from=build /src/server/dist ./dist
COPY --from=build /src/LICENSE /src/COPYRIGHT ./
USER 10001
EXPOSE 8080
VOLUME ["/data"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD ["node", "dist/healthcheck.mjs"]
ENTRYPOINT ["node", "dist/server.mjs"]

# --- Integration tests: the image with the sources and the test tools (scripts/integration.mjs) ----
# Built only with --target integration.
FROM runtime AS integration
USER root
COPY --from=build /src /src
RUN mkdir /out && chown 10001:10001 /out
USER 10001
ENV INTEGRATION_OUTPUT=/out XDG_DATA_HOME=/tmp
WORKDIR /src/server
HEALTHCHECK NONE
ENTRYPOINT ["node", "../node_modules/vitest/vitest.mjs", "run", "--config", "vitest.integration.config.mts", "--configLoader", "native"]

# --- The image: the last stage is what a build without --target gives -------------------------------
FROM runtime
