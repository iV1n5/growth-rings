#!/bin/bash

# Update script for investments app
# Usage: ./update.sh [--no-build]

set -e  # exit on error

APP_DIR="$HOME/investments"
DJANGO_DIR="$APP_DIR/investments-django"
REACT_DIR="$APP_DIR/investments-react"
VENV_DIR="$APP_DIR/.venv"

# Parse arguments
BUILD=true
for arg in "$@"; do
    if [ "$arg" == "--no-build" ]; then
        BUILD=false
    fi
done

echo ">>> Pulling latest changes from git..."
cd "$APP_DIR"
git pull

echo ">>> Updating Python dependencies..."
source "$VENV_DIR/bin/activate"
pip install -r "$DJANGO_DIR/requirements.txt" --quiet

echo ">>> Running Django migrations..."
cd "$DJANGO_DIR"
python manage.py migrate

echo ">>> Restarting Django..."
sudo systemctl restart investments-django

echo ">>> Restarting Huey..."
sudo systemctl restart investments-huey

if [ "$BUILD" = true ]; then
    echo ">>> Updating Node dependencies..."
    cd "$REACT_DIR"
    npm install --silent

    echo ">>> Building React..."
    npm run build

    echo ">>> Reloading nginx..."
    sudo systemctl reload nginx
else
    echo ">>> Skipping React build (--no-build)"
fi

echo ""
echo ">>> Done! Checking services status..."
sudo systemctl status investments-django investments-huey --no-pager