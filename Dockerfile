FROM node:22-alpine
WORKDIR /app
COPY . .
ENV HOST=0.0.0.0 NODE_ENV=production
EXPOSE 3000
CMD ["node", "server.js"]
