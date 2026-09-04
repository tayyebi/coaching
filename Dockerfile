# syntax=docker/dockerfile:1

FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:22-alpine AS builder
WORKDIR /app
ENV TZ=Asia/Tehran
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npx prisma generate && npm run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV TZ=Asia/Tehran
# The standalone server binds loopback by default, which is unreachable from outside the
# container; compose publishes this port to the host.
ENV HOSTNAME=0.0.0.0
ENV PORT=3000

# The full node_modules, not just the standalone trace: `docker-entrypoint.sh` runs the
# Prisma CLI (`migrate deploy`) before the server starts, and the CLI plus its schema/
# migration engines are devDependencies that Next's build never traces into
# `.next/standalone` — that only follows what the running app itself requires.
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/prisma.config.ts ./prisma.config.ts
COPY --from=builder /app/package.json ./package.json

COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public

COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh

EXPOSE 3000
ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["node", "server.js"]
