FROM node:22-alpine
WORKDIR /app
COPY muzo/server.mjs ./server.mjs
COPY muzo/server.test.mjs ./server.test.mjs
RUN node --check ./server.mjs && node --test ./server.test.mjs
ENV NODE_ENV=production
ENV PORT=8080
EXPOSE 8080
CMD ["node", "server.mjs"]
