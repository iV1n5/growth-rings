FROM node:20-alpine AS build

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .

ARG REACT_APP_API_URL
ENV REACT_APP_API_URL=$REACT_APP_API_URL
ENV NODE_ENV=production

RUN echo "Dockerfile react REACT_APP_API_URL=${REACT_APP_API_URL}"

RUN npm run build

# Keep container running to serve volume
CMD ["tail", "-f", "/dev/null"]