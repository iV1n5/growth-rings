from rest_framework.permissions import BasePermission


class IsGroupMember(BasePermission):
    group_name = None  # Abstract attribute to be set in subclasses

    def has_permission(self, request, view):
        if request.user.is_superuser:
            return True

        if not self.group_name:
            raise ValueError("Group name not specified in the permission class")

        return request.user.groups.filter(name=self.group_name).exists()


class IsOfficeMember(IsGroupMember):
    group_name = "office-team"


class IsGardener(IsGroupMember):
    group_name = "gardeners"


class IsPackingTeamMember(IsGroupMember):
    group_name = "packing-team"


class IsReseller(IsGroupMember):
    group_name = "resellers"
