# leipzig

## Table of Contents

- [Installation](#installation)

## Installation - Overview

1. git clone
2. upload server private key /nginx/certs/privkey.pem
3. cp .env.sample .env
4. POSTGRES_PASSWORD=adbpassword docker-compose up -d
5. [optional] python manage.py loaddata vegetables.json deliverystations.json vegetablefamily.json groups.json grouppermissions.json users.json reseller.json crates.json

## Installation - Detailed steps

connect to the virtual machine
upload my git key
pull the repository

> > \leipzig
> > install docker
> > install docker-compose
> > run docker
> > create the .env file
> > upload the key
> > build with docker-compose >> create the image
> > run with docker-compose >> run the image in a container

connect to the virtual machine
pull the repository (update the code) - git pull origin main
stop the container
delete the container
build with docker-compose >> create the image
run with docker-compose >> run the image in a container
