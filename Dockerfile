FROM node:22-alpine
RUN apk add --no-cache ffmpeg
ENV NODE_ENV=production FFMPEG_BIN=/usr/bin/ffmpeg REELBOX_CONTAINER=1
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && npm cache clean --force
COPY server.js hub.js disk.js network.js index.html app.js studio.js style.css ./
RUN mkdir recovery .reelbox && chown node:node recovery .reelbox
USER node
EXPOSE 3000
CMD ["node", "server.js"]
