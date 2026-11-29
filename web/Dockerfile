FROM node:24-bookworm-slim AS build
WORKDIR /source
COPY web/package*.json ./
RUN --mount=type=cache,target=/root/.npm npm ci
COPY web/ ./
ARG NEXT_PUBLIC_PORTFOLIO_RESUME_PATH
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
