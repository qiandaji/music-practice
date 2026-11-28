# ---- 阶段一：构建前端 ----
FROM node:24-alpine AS frontend-build
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN NODE_OPTIONS=--max-old-space-size=1024 GOMAXPROCS=2 npm run build

# ---- 阶段二：运行后端 + 托管前端静态文件 ----
FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY backend/package*.json backend/
RUN cd backend && npm ci --omit=dev --no-audit --no-fund
COPY backend/src backend/src
COPY --from=frontend-build /app/frontend/dist frontend/dist
VOLUME /app/data
EXPOSE 8080
CMD ["node", "backend/src/index.js"]
