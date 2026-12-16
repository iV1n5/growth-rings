# Deployment guide (Ubuntu + systemd + nginx)

How to run the app on your own server. To just try it on your computer, see the
[quick start](../README.md#quick-start).

> **Keep it on a private network** (LAN or VPN): this setup has no HTTPS and uses Django's development server.

## Requirements

- Ubuntu 24.x
- Git
- Python 3.11
- Node.js 20.x (via nvm)
- nginx

---

## 1. System Dependencies

### Git

```bash
sudo apt update
sudo apt install git
```

### Python 3.11

```bash
sudo apt install software-properties-common -y
sudo add-apt-repository ppa:deadsnakes/ppa
sudo apt update
sudo apt install python3.11 python3.11-venv
```

### Node.js via nvm

```bash
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.39.0/install.sh | bash
source ~/.bashrc
nvm install 20
nvm use 20
```

### nginx

```bash
sudo apt install nginx
```

---

## 2. SSH Deploy Key

Generate a deploy key for GitHub:

```bash
ssh-keygen -t ed25519 -C "github-deploy-investments" -f ~/.ssh/github_deploy_investments
```

Add the public key to GitHub under **Repository → Settings → Deploy keys**:

```bash
cat ~/.ssh/github_deploy_investments.pub
```

Configure `~/.ssh/config`:

```
Host github-investments
    HostName github.com
    AddKeysToAgent yes
    IdentityFile ~/.ssh/github_deploy_investments
```

---

## 3. Clone the Repository

```bash
cd ~
git clone git@github-investments:<github-username>/investments.git
```

---

## 4. Create the /srv symlink

nginx serves files from `/srv/investments`. Create the symlink and grant nginx traversal permission:

```bash
sudo ln -s ~/investments /srv/investments
sudo chmod o+x ~/investments
sudo chmod o+x ~
```

---

## 5. Python Virtual Environment

```bash
cd ~/investments
python3.11 -m venv .venv
source .venv/bin/activate
pip install -r investments-django/requirements.txt
```

---

## 6. Django Setup

```bash
cd ~/investments/investments-django
python manage.py migrate
```

Put your local settings in place before running the migrations: copy
`leipzig/settings_local.sample.py` to `leipzig/settings_local.py` (git-ignored), then

- set your own `SECRET_KEY` (it signs the login tokens: with the default one, which is public, anyone could forge them) and `DEBUG = False`;
- keep the SQLite block, or delete it to use PostgreSQL: `pip install psycopg2-binary` and set
  `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_HOST`, `POSTGRES_PORT`;
- optionally fill in `SMTP_*` for the emails about expiring savings accounts.

---

## 7. React Build

Set the API URL and build:

```bash
cd ~/investments/investments-react
echo "REACT_APP_API_URL=http://<server-ip>:8000" > .env
npm install
npm run build
```

---

## 8. nginx Configuration

Create a symlink to the nginx config in the repo:

```bash
sudo ln -s /srv/investments/nginx/nginx.conf /etc/nginx/sites-enabled/investments
sudo rm /etc/nginx/sites-enabled/default  # remove default site if present
sudo nginx -t
sudo systemctl reload nginx
```

The app will be available at `http://<server-ip>:8765`.

---

## 9. systemd Services

### Django — `/etc/systemd/system/investments-django.service`

```ini
[Unit]
Description=Investments Django Backend
After=network.target

[Service]
User=<username>
WorkingDirectory=/home/<username>/investments/investments-django
Environment="PATH=/home/<username>/investments/.venv/bin"
ExecStart=/home/<username>/investments/.venv/bin/python manage.py runserver 0.0.0.0:8000
Restart=always

[Install]
WantedBy=multi-user.target
```

### Huey — `/etc/systemd/system/investments-huey.service`

```ini
[Unit]
Description=Investments Huey Task Queue
After=network.target investments-django.service

[Service]
User=<username>
WorkingDirectory=/home/<username>/investments/investments-django
Environment="PATH=/home/<username>/investments/.venv/bin"
ExecStart=/home/<username>/investments/.venv/bin/python manage.py run_huey
Restart=always

[Install]
WantedBy=multi-user.target
```

Enable and start:

```bash
sudo systemctl daemon-reload
sudo systemctl enable investments-django investments-huey
sudo systemctl start investments-django investments-huey
sudo systemctl status investments-django investments-huey
```

---

## 10. Updates

Use `update.sh` from the repo root:

```bash
./update.sh            # full update including React build
./update.sh --no-build # skip React build (Python/Django changes only)
```

---

## Useful Commands

```bash
# Check service status
sudo systemctl status investments-django investments-huey

# View logs
journalctl -u investments-django -f
journalctl -u investments-huey -f
sudo tail -f /var/log/nginx/error.log

# Restart services manually
sudo systemctl restart investments-django
sudo systemctl restart investments-huey
sudo systemctl reload nginx
```
