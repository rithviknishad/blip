# The page. Build from the root of the repo:
#   docker build -f deploy/web/Dockerfile --build-arg VERSION=<version> -t <image> .
# Only dist/ reaches the image. deploy/web/Dockerfile.dockerignore keeps local files out.

# syntax=docker/dockerfile:1
# The built page is the same for every processor, so this part runs on the builder's own.
FROM --platform=$BUILDPLATFORM node:24-alpine AS build
WORKDIR /repo
COPY frontend/ ./frontend/
COPY docs/contracts/ ./docs/contracts/
COPY docs/design/ ./docs/design/
WORKDIR /repo/frontend
ARG VERSION=dev
ENV VITE_VERSION=$VERSION
RUN npm ci --no-audit --no-fund \
 && npm run build

FROM nginxinc/nginx-unprivileged:1.29-alpine AS runtime
# The name server of the network it runs in, so that nginx finds the API by name.
ENV NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1
COPY deploy/web/16-blip.envsh /docker-entrypoint.d/
COPY deploy/web/default.conf.template /etc/nginx/templates/
COPY deploy/web/page.conf /etc/nginx/blip/
COPY --from=build /repo/frontend/dist/ /usr/share/nginx/html/
EXPOSE 8080 8081
