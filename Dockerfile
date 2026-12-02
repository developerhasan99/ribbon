# Railway builds this automatically. Runtime env: see docs/DEPLOY.md.
FROM node:22-alpine
RUN apk add --no-cache openssl
WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
COPY extensions/ribbon-discount/package.json extensions/ribbon-discount/
COPY extensions/ribbon-guard/package.json extensions/ribbon-guard/
RUN npm ci --include=dev --ignore-scripts=false

COPY . .
RUN npx prisma generate && npm run build && npm prune --omit=dev && npm cache clean --force

EXPOSE 3000
# Applies pending migrations, then serves. Railway injects PORT.
CMD ["sh", "-c", "npx prisma migrate deploy && npm run start"]
