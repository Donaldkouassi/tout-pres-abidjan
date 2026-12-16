FROM node:24-slim

WORKDIR /app

COPY package.json ./
COPY src ./src
COPY public ./public
COPY data/uploads ./data/uploads

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3000
ENV DB_PATH=/app/data/toutpres.db

EXPOSE 3000

CMD ["node", "src/server.js"]
