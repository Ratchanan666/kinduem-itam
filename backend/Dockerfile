FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
# tsx is a devDependency but is used for migrations/seed via the CLI
RUN npm ci --include=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY assets ./assets
COPY tsconfig.json ./
COPY src ./src
USER node
EXPOSE 4000
# Run migrations, then start the API. Seeding is a deliberate manual step: `docker compose exec backend npm run db:seed`
CMD ["sh", "-c", "npm run db:migrate && node dist/server.js"]


