# Production image for the web app (apps/web). The host sets PORT; `next start` reads it and
# listens on all interfaces. Local run: docker build -t tollbooth-web . && docker run -p 3000:3000 tollbooth-web
FROM node:22-slim
ENV NEXT_TELEMETRY_DISABLED=1 COREPACK_ENABLE_DOWNLOAD_PROMPT=0
WORKDIR /app

RUN corepack enable

# The whole workspace is needed before install: the root postinstall compiles shared/.
COPY . .
RUN pnpm install --frozen-lockfile && pnpm --filter "@tollbooth/web..." build

# The app reads shared/fixtures and docs/ relative to apps/web, so it runs from there.
WORKDIR /app/apps/web
ENV NODE_ENV=production
USER node
CMD ["node_modules/.bin/next", "start"]
