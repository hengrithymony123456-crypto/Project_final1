"""Compatibility shims for this project's Django version on Python 3.15.

Django 4.2's ``BaseContext.__copy__`` relies on ``copy.copy(super())``. On
Python 3.15 that no longer copies the instance attributes, so the admin's
inclusion tags (``{% result_list %}``, ``{% search_form %}``, ...) crash when
they clone the template context:

    AttributeError: 'super' object has no attribute 'dicts'

Rebuilding the copy manually keeps changelist/form pages working without
upgrading Django.
"""

from django.template.context import BaseContext


def _base_context_copy(self):
    duplicate = object.__new__(type(self))
    duplicate.__dict__ = self.__dict__.copy()
    duplicate.dicts = self.dicts[:]
    return duplicate


if not getattr(BaseContext, "_bbu_copy_patch", False):
    BaseContext.__copy__ = _base_context_copy
    BaseContext._bbu_copy_patch = True
