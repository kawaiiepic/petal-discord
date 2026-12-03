FROM node:24-alpine
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --ignore-scripts --no-audit --no-fund
COPY start.mjs ./
COPY scripts/register-discord-commands.mjs /app/scripts/register-discord-commands.mjs
USER node
CMD ["node","start.mjs"]
