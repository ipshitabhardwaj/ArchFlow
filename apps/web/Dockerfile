# Static web app behind nginx, which also proxies /api and /collab so the browser sees one origin.
FROM node:22-slim AS build
RUN npm install -g pnpm@10.28.2
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile && pnpm build

FROM nginx:1.27-alpine
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
EXPOSE 80
