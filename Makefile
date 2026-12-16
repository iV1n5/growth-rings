# Django project commands

VENV = ../.venv/bin/python
DJANGO_DIR = investments-django

.PHONY: help runserver migrate makemigrations createsuperuser seed-demo shell install test

help:
	@echo "Available commands:"
	@echo "  make runserver     - Start Django development server"
	@echo "  make migrate       - Apply database migrations"
	@echo "  make makemigrations- Create new migrations"
	@echo "  make createsuperuser- Create Django admin user"
	@echo "  make seed-demo     - Fill an empty database with demo data"
	@echo "  make shell         - Start Django shell"
	@echo "  make install       - Install Python dependencies"
	@echo "  make test          - Run tests"

runserver:
	cd $(DJANGO_DIR) && $(VENV) manage.py runserver

migrate:
	cd $(DJANGO_DIR) && $(VENV) manage.py migrate

makemigrations:
	cd $(DJANGO_DIR) && $(VENV) manage.py makemigrations

createsuperuser:
	cd $(DJANGO_DIR) && $(VENV) manage.py createsuperuser

seed-demo:
	cd $(DJANGO_DIR) && $(VENV) manage.py seed_demo

shell:
	cd $(DJANGO_DIR) && $(VENV) manage.py shell

install:
	cd $(DJANGO_DIR) && $(VENV) -m pip install -r requirements.txt

test:
	cd $(DJANGO_DIR) && $(VENV) manage.py test

# React commands
react-install:
	cd investments-react && npm install

react-start:
	cd investments-react && npm start

react-build:
	cd investments-react && npm run build

# Docker commands
docker-up:
	docker-compose up

docker-build:
	docker-compose up --build

docker-down:
	docker-compose down
