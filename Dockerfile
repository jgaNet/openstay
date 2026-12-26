# The API server, MCP over HTTP at /mcp included, as deployments/k8s runs it. The sources run as they are, through tsx
# (the path aliases of tsconfig.json resolve at load), so there is no build step: tsx is a dependency of the server, and the
# image installs the dependencies alone, none of the tooling (tests, linters, browsers): the image is that install and the files
# the server reads — src, the exposure fragments the MCP catalogue is loaded from (process.cwd()/exposure), and the MCP
# Apps views it serves (process.cwd()/mcp-apps, read when the server starts: without them it does not start), with the one file of
# the site a view inlines (web/static/ink-stamp.js, the passport's stamps), which also draws the welcome stamp of the welcome email,
# in the type the image installs (Inter, and DejaVu Sans for the signs Inter lacks: WelcomeStampImage.ts).
# Docker Hub's official image, through Google's mirror of it: Docker Hub refuses the runners' anonymous pulls at times.
FROM mirror.gcr.io/library/node:24-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8

RUN apt-get update \
    && apt-get install -y --no-install-recommends fonts-inter fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json yarn.lock ./
COPY vendor ./vendor
RUN yarn install --frozen-lockfile --non-interactive --production && yarn cache clean

COPY tsconfig.json ./
COPY exposure ./exposure
COPY mcp-apps ./mcp-apps
COPY web/static/ink-stamp.js ./web/static/ink-stamp.js
COPY src ./src

ENV HOST=0.0.0.0 \
    PORT=10000
EXPOSE 10000

USER node
CMD ["node", "--import", "tsx", "src/Bootstrap/Fastify/application.ts"]
