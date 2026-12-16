"""Local overrides — copy to settings_local.py (git-ignored) and edit.

Everything defined here wins over settings.py.
"""

from pathlib import Path

DEBUG = True

# SQLite: no database server needed for local development.
# Remove this block to use the PostgreSQL settings (POSTGRES_* env vars).
DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": Path(__file__).resolve().parent.parent / "investments-dev.sqlite3",
    }
}

# Outside local development, set your own secret key: it also signs the JWTs.
# python -c "from django.core.management.utils import get_random_secret_key as k; print(k())"
# SECRET_KEY = "..."

# SMTP — used by the savings account expiry notification task
# SMTP_SERVER = "smtp.example.com"
# SMTP_PORT = 587
# SMTP_USERNAME = "..."
# SMTP_PASSWORD = "..."
# NOTIFICATION_EMAIL = ""  # fallback recipient (used when an account's user has no email)
