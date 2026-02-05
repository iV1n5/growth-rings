#!/bin/sh

# Substitute environment variables in nginx config
envsubst '${SERVER_NAME} ${PORT_HTTP}' < /etc/nginx/template.conf > /etc/nginx/conf.d/default.conf

# Test nginx config
nginx -t

exec "$@"