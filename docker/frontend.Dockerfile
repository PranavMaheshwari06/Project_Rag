# Containerization phase — NOT used in the local no-Docker run.
# Build context is the frontend/ folder: docker build -f docker/frontend.Dockerfile frontend

FROM node:20-slim@sha256:2cf067cfed83d5ea958367df9f966191a942351a2df77d6f0193e162b5febfc0 AS build

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# the address the browser calls the API at; the build refuses to run without it (csp.ts)
ARG VITE_API_BASE
ENV VITE_API_BASE=$VITE_API_BASE
RUN npm run build

FROM nginx:1.27-alpine@sha256:65645c7bb6a0661892a8b03b89d0743208a18dd2f3f17a54ef4b76fb8e2f2a10

COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
