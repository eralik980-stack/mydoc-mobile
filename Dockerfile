# Шлюз MyDoc (BFF). Node 24 запускает TypeScript без сборки.
#   docker build -t mydoc-gateway .
#   docker run -p 8787:8787 -e MYDOC_TOKEN=<токен> -e ALLOW_ORIGIN=https://<домен приложения> mydoc-gateway
# Без MYDOC_TOKEN шлюз работает на демо-данных.
FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=8787
COPY src/core ./src/core
COPY server/index.ts server/app.ts ./server/
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:8787/health || exit 1
CMD ["node", "--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "server/index.ts"]
