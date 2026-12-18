# Build from the repository root so the page files are in the build context:
#   docker build -f deploy/Dockerfile -t turn-doctor .
FROM nginx:1.27-alpine
COPY index.html app.js style.css /usr/share/nginx/html/
COPY docs/ /usr/share/nginx/html/docs/
EXPOSE 80