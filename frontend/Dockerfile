# Builds static SPA bundle into /app/dist.
# Do NOT hardcode a specific production web server until the target server environment is confirmed;
# copy /app/dist to IIS, Nginx, Caddy, Apache, or serve behind your corporate reverse proxy.
FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY index.html tsconfig.json vite.config.ts ./
COPY src ./src
RUN npm run build

# Used by docker-compose.yml: serves the SPA and forwards /api to the backend.
# For another web server, build with `--target build` and copy /app/dist instead.
FROM nginx:1.28-alpine AS web
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
