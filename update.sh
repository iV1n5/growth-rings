#!/bin/bash

# Ask for POSTGRES_PASSWORD input
read -sp "Enter the POSTGRES_PASSWORD: " POSTGRES_PASSWORD
echo

# Ask for EMAIL_HOST_PASSWORD input
read -sp "Enter the EMAIL_HOST_PASSWORD: " EMAIL_HOST_PASSWORD
echo

# cd /leipzig

pwd

# stop all containers
docker stop $(docker ps -aq)

# delete all containers
docker rm $(docker ps -aq)

# delete all images
docker rmi $(docker images -q)

# delete volumes
docker volume rm leipzig_react_build

# pull from git
GIT_SSH_COMMAND='ssh -i ~/.ssh/github-leipzig-deploy' git pull origin main

# rebuild the images
POSTGRES_PASSWORD=$POSTGRES_PASSWORD EMAIL_HOST_PASSWORD=$EMAIL_HOST_PASSWORD docker-compose build

# run all the containers
POSTGRES_PASSWORD=$POSTGRES_PASSWORD EMAIL_HOST_PASSWORD=$EMAIL_HOST_PASSWORD docker-compose up -d

# delete all dangling staff and cache
docker system prune -f --volumes