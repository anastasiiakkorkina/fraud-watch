# syntax=docker/dockerfile:1
# ---------- Dockerfile is used to build the application image ----------


# ---------- Stage 1: install ALL dependencies (incl. dev, needed for the TypeScript build) ----------
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# ---------- Stage 2: compile TypeScript -> JavaScript ----------
FROM deps AS build
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
# tsc only compiles .ts files, so the dashboard HTML is copied separately
RUN npm run build && cp -r src/api/public dist/api/public

# ---------- Stage 3: small runtime image (production deps + compiled code only) ----------
FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
# Security: do not run as root inside the container
USER node
EXPOSE 3000
# Default command = API. Docker Compose overrides it for generator and detector.
CMD ["node", "dist/api/index.js"]