FROM node:20-alpine AS builder
WORKDIR /app

# The client always uses same-origin /galene/ws (see nginx.conf).
# Declared so existing compose build args are accepted.
ARG VITE_GALENE_URL

COPY package*.json ./
RUN npm install
COPY . .
RUN npm run build

FROM nginx:alpine
COPY --from=builder /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
