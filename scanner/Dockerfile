FROM node:20-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    clamav \
    clamav-freshclam \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && freshclam || true

WORKDIR /app
COPY package.json ./
COPY server.js ./

ENV NODE_ENV=production
ENV PORT=8080

USER node
EXPOSE 8080
CMD ["node", "server.js"]
