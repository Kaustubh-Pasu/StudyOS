FROM node:24-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY src ./src
EXPOSE 3001
ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV STUDYOS_IN_DOCKER=1
CMD ["node", "src/index.js"]
