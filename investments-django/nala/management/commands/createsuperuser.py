import getpass
from django.contrib.auth.management.commands import createsuperuser
from django.core.management import CommandError
from django.utils.translation import gettext_lazy as _

PASSWORD_FIELD = createsuperuser.PASSWORD_FIELD


class Command(createsuperuser.Command):
    def handle(self, *args, **kwargs):
        # return super().handle(*args, **kwargs)

        first_name_field = self.UserModel._meta.get_field("first_name")
        last_name_field = self.UserModel._meta.get_field("last_name")

        first_name = self.get_input_data(first_name_field, _("First name: "), "")

        last_name = self.get_input_data(first_name_field, _("Last name: "), "")

        password = None
        # Prompt for a password if the model has one.
        while password is None:
            password1 = getpass.getpass()
            password2 = getpass.getpass("Password (again): ")
            if password1 != password2:
                self.stderr.write("Error: Your passwords didn't match.")
                # Don't validate passwords that don't match.
                continue
            if password1.strip() == "":
                self.stderr.write("Error: Blank passwords aren't allowed.")
                # Don't validate blank passwords.
                continue

            password = password1

        user = self.UserModel.objects.create_superuser(
            first_name, last_name, password=password
        )

        print(f"User {user} created")
