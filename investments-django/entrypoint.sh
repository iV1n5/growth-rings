#!/bin/sh

echo "entrypoint.sh START"

set -e

python manage.py migrate
python manage.py collectstatic --noinput

# Start the Gunicorn server - Log ins app/logs Verzeichnis statt /var/log
echo "Starting server..."
gunicorn --bind 0.0.0.0:8000 \
    --workers ${GUNICORN_WORKERS:-3} \
    --access-logfile /app/logs/gunicorn-access.log \
    --error-logfile /app/logs/gunicorn-error.log \
    leipzig.wsgi:application

echo "entrypoint.sh END"