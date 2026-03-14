#!/bin/bash

# Update script for investments app
# Usage: ./update.sh

set -e  # exit on error

APP_DIR="$HOME/investments"
DJANGO_DIR="$APP_DIR/investments-django"
REACT_DIR="$APP_DIR/investments-react"
VENV_DIR="$APP_DIR/.venv"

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

echo ">>> Updating Node dependencies..."
cd "$REACT_DIR"
npm install --silent

echo ">>> Building React..."
npm run build

echo ""
echo ">>> Done! Checking services status..."
sudo systemctl status investments-django investments-react --no-pager
