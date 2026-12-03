FROM node:24-alpine
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --ignore-scripts --no-audit --no-fund
COPY start.mjs monitor.mjs welcome.mjs ./
COPY scripts/register-discord-commands.mjs /app/scripts/register-discord-commands.mjs
RUN mkdir -p /app/state && chown node:node /app/state
USER node
CMD ["node","start.mjs"]
