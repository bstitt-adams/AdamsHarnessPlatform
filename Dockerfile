# Adams Platform web app — Next.js standalone image for Azure Container Apps.
# Build in the cloud (no local Docker needed):
#   az acr build -r adamsplatformacr -t adams-web:<tag> --build-arg NEXT_PUBLIC_...=... .
# NEXT_PUBLIC_* values are inlined into the client bundle at build time, so they
# must be passed as build args. Server secrets are injected at runtime by the
# Container App and are never baked into the image.

FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM node:22-bookworm-slim AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Firebase web config is public-by-design client configuration (inlined into
# the browser bundle either way) — baked directly so builds don't depend on
# build-args. NEXT_PUBLIC_APP_URL can still be overridden via --build-arg.
ARG NEXT_PUBLIC_APP_URL
ENV NEXT_TELEMETRY_DISABLED=1 \
    NEXT_OUTPUT=standalone \
    NEXT_PUBLIC_FIREBASE_API_KEY=AIzaSyAL_3r8LloMUSA9n0pZG8AitcoQQitj4gk \
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=adamselectharnessplatform.firebaseapp.com \
    NEXT_PUBLIC_FIREBASE_PROJECT_ID=adamselectharnessplatform \
    NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=adamselectharnessplatform.firebasestorage.app \
    NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=463693668608 \
    NEXT_PUBLIC_FIREBASE_APP_ID=1:463693668608:web:9787642d90c28f486b13e5 \
    NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID=G-XH8ZS8QWCF \
    NEXT_PUBLIC_ENTRA_TENANT_ID=9cce6218-67d2-4063-9865-ff908a09f964 \
    NEXT_PUBLIC_ENTRA_CLIENT_ID=c8e51837-7dc0-48cb-bc09-71747169359f \
    NEXT_PUBLIC_DATA_BACKEND=postgres \
    NEXT_PUBLIC_APP_URL=$NEXT_PUBLIC_APP_URL
RUN npm run build

FROM node:22-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
RUN groupadd --system --gid 1001 nodejs && useradd --system --uid 1001 --gid nodejs nextjs
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/public ./public
USER nextjs
EXPOSE 3000
CMD ["node", "server.js"]
