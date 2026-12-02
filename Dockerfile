FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && mkdir /data && chown node:node /data
COPY *.mjs ./
COPY public ./public
USER node
ENV NODE_ENV=production HOST=0.0.0.0 DB_PATH=/data/tailor.sqlite
EXPOSE 3000
VOLUME ["/data"]
CMD ["node","server.mjs"]
