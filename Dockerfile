# syntax=docker/dockerfile:1

FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# Also the image the one-shot `migrate` service runs from — it needs the full dependency
# tree, because the Prisma CLI pulls in more than the runtime does.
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

# Migrations are NOT run from this image — the `migrate` service owns that. This stage
# carries only what serving needs, which keeps it small enough to build on a modest VPS.
# The generated client is copied explicitly because Next's tracing does not reliably pick
# up `.prisma/client`.
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/node_modules/@prisma ./node_modules/@prisma

COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public

EXPOSE 3000
CMD ["node", "server.js"]
