FROM node:20-alpine

# Install Docker CLI and Docker Compose plugin
# checking apk for docker-compose support
RUN apk add --no-cache docker-cli docker-cli-compose

WORKDIR /app

COPY package*.json ./
RUN npm install

COPY . .

EXPOSE 3000

CMD ["npm", "start"]
