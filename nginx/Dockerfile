FROM nginx:alpine

# Install envsubst
RUN apk add --no-cache gettext

# Copy entrypoint script
COPY entrypoint.sh /usr/local/bin/
RUN chmod +x /usr/local/bin/entrypoint.sh

# Remove default config
RUN rm /etc/nginx/conf.d/default.conf

# Copy nginx template
COPY nginx.conf /etc/nginx/template.conf

EXPOSE 80

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
CMD ["nginx", "-g", "daemon off;"]