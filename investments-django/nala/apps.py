from django.apps import AppConfig


class KolaConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "nala"

    def ready(self):
        import nala.tasks  # noqa: F401 — registers Huey periodic tasks
