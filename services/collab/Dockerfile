# Collaboration service. Build context: repository root.
FROM node:22-slim AS build
RUN npm install -g pnpm@10.28.2
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.json ./
COPY packages ./packages
COPY services ./services
COPY apps/web/package.json ./apps/web/package.json
RUN pnpm install --frozen-lockfile --filter "@archflow/collab-service..." \
 && pnpm exec tsc -p packages/contracts && pnpm exec tsc -p packages/simulation-engine \
 && pnpm exec tsc -p packages/collab && pnpm exec tsc -p services/collab

FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app /app
USER node
EXPOSE 1235
CMD ["node", "services/collab/dist/main.js"]
