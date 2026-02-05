import re
import uuid
from django.contrib.auth.models import (
    AbstractBaseUser,
    BaseUserManager,
    PermissionsMixin,
)
from django.utils.translation import gettext_lazy as _
from django.core.exceptions import ObjectDoesNotExist
from django.db import models
from django.utils import timezone
from django.http import Http404


class UserManager(BaseUserManager):
    def get_object_by_public_id(self, public_id):
        try:
            instance = self.get(public_id=public_id)
            return instance
        except (ObjectDoesNotExist, ValueError, TypeError):
            return Http404

    @classmethod
    def sanitize_input(cls, s):
        return re.sub(r"[^a-z]", "", s.lower())

    def create_user(self, first_name, last_name, password=None, **kwargs):
        if first_name is None:
            raise TypeError(_("Users must have a first name."))
        if last_name is None:
            raise TypeError(_("Users must have a last name."))

        kwargs["first_name"] = first_name
        kwargs["last_name"] = last_name

        # TODO: generate a password for the user instead of asking a password during the registration process
        if password is None:
            raise TypeError("User must have an password.")

        # User Name

        username_list = [first_name, last_name]

        homonyms = self.filter(first_name=first_name, last_name=last_name)

        if homonyms:
            username_list.append(str(len(homonyms) + 1))

        kwargs["username"] = ".".join(s.lower() for s in username_list)

        # Saving

        user = self.model(**kwargs)
        user.set_password(password)
        user.save(using=self._db)

        return user

    def create_superuser(self, *args, **kwargs):
        """
        Create and return a `User` with superuser (admin)
        permissions.
        """

        user = self.create_user(*args, **kwargs)

        user.is_superuser = True
        user.is_staff = True
        user.save(using=self._db)

        return user


class User(AbstractBaseUser, PermissionsMixin):
    public_id = models.UUIDField(
        db_index=True, unique=True, default=uuid.uuid4, editable=False
    )
    username = models.CharField(db_index=True, max_length=255, unique=True)
    first_name = models.CharField(max_length=255)
    last_name = models.CharField(max_length=255)
    email = models.EmailField(db_index=True, unique=True, blank=True, null=True)
    language = models.CharField(max_length=2, default="en")
    is_active = models.BooleanField(default=True)
    is_staff = models.BooleanField(default=False)
    is_superuser = models.BooleanField(default=False)
    date_joined = models.DateTimeField(_("date joined"), default=timezone.now)
    updated = models.DateTimeField(auto_now_add=True)
    USERNAME_FIELD = "username"
    REQUIRED_FIELDS = ["first_name", "last_name"]

    objects = UserManager()

    def __str__(self):
        return f"{self.username}"

    @property
    def name(self):
        return f"{self.first_name} {self.last_name}"

    def get_full_name(self):
        return self.name

    def get_short_name(self):
        return self.first_name
