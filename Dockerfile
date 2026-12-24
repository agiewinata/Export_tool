# Muara in one container: builds the web app and runs the server that serves it.
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-slim
WORKDIR /app
# Listens for other computers, so the server refuses to start without APP_PASSWORD
ENV NODE_ENV=production PORT=8080 HOST=0.0.0.0 DB_PATH=/data/muara.db
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/server/package.json server/
COPY --from=build /app/server/dist server/dist
COPY --from=build /app/web/dist web/dist
# Run as the unprivileged node user, not root, so a break-in can't take over the container
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 8080
CMD ["node", "--no-warnings=ExperimentalWarning", "server/dist/index.js"]
