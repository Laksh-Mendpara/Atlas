FROM node:24-bookworm-slim AS build
WORKDIR /source
COPY web/package*.json ./
RUN --mount=type=cache,target=/root/.npm npm ci
COPY web/ ./
COPY cmd /atlas-source/cmd
COPY internal /atlas-source/internal
COPY migrations /atlas-source/migrations
COPY deploy/kubernetes /atlas-source/deploy/kubernetes
COPY deploy/go.Dockerfile /atlas-source/deploy/go.Dockerfile
COPY go.mod go.sum /atlas-source/
RUN mkdir -p public/atlas-media && \
    tar -czf public/atlas-media/source.tar.gz -C /atlas-source .
ARG NEXT_PUBLIC_PORTFOLIO_RESUME_PATH
ARG NEXT_PUBLIC_UMAMI_WEBSITE_ID
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build --chown=node:node /source/.next/standalone ./
COPY --from=build --chown=node:node /source/.next/static ./.next/static
COPY --from=build --chown=node:node /source/public ./public
USER node
EXPOSE 3000
CMD ["node", "server.js"]
