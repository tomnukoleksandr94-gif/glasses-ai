FROM node:20-alpine
WORKDIR /app
COPY . .
ENV PORT=8787 STATIC_DIR=/app
EXPOSE 8787
CMD ["node", "server/server.js"]
