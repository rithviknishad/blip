# The MCP server, for agents. Build from the root of the repo:
#   docker build -f mcp/Dockerfile --build-arg VERSION=<version> -t <image> .
# The bundle holds the parts of the app that it uses, so the image needs no dependencies.

# syntax=docker/dockerfile:1
# The bundle is the same for every processor, so this part runs on the builder's own.
FROM --platform=$BUILDPLATFORM node:24-alpine AS build
WORKDIR /repo/mcp
COPY mcp/package.json mcp/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/src/ ../frontend/src/
COPY frontend/public/locale/ ../frontend/public/locale/
COPY LICENSES/ ../LICENSES/
COPY mcp/build.mjs mcp/tsconfig.json ./
COPY mcp/src/ ./src/
# Fails when the licences of the libraries in the bundle are not the ones in the repo.
RUN node build.mjs --check

FROM node:24-alpine AS runtime
WORKDIR /app
COPY --from=build /repo/mcp/dist/server.mjs ./
COPY LICENSE LICENSES/mcp.txt ./licenses/
ARG VERSION=dev
ENV NODE_ENV=production VERSION=$VERSION
# The number of the user `node`, so that Kubernetes can tell that it is not root.
USER 1000
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT ?? 3000}/health`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "server.mjs"]
