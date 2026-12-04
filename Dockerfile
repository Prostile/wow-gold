FROM node:20-alpine
WORKDIR /app
COPY . .
ENV DATA_FILE=/data/state.json
VOLUME /data
EXPOSE 3000
CMD ["node", "server.js"]
