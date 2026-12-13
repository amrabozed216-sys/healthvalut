# HealthVault. No dependencies, so there is nothing to install and nothing that
# can fail at build time. Railway picks this file up automatically and skips its
# own builder.
FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production
# Default only: a PORT set by the platform at runtime wins, because the server
# reads process.env.PORT first.
ENV PORT=8787
ENV HOST=0.0.0.0

COPY package.json ./
COPY server ./server
COPY www ./www

# The app writes one JSON file. Make that directory exist and belong to the
# unprivileged user the container runs as.
RUN mkdir -p /app/server/data && chown -R node:node /app
USER node

EXPOSE 8787

CMD ["node", "server/hv-server.js"]
