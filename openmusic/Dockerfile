FROM node:22-alpine
WORKDIR /app
COPY openmusic/server.mjs ./server.mjs
COPY openmusic/server.test.mjs ./server.test.mjs
RUN node --check server.mjs && node --test server.test.mjs
ENV NODE_ENV=production
ENV PORT=8080
EXPOSE 8080
CMD ["node", "server.mjs"]
