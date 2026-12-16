"""CRUD tabanı ile işlem kaydı arasındaki bağlantı (docs/backend/logging.md "Eylemi kim bildirir").

Bu dosya her projede vardır, loglama katmanı olmayabilir: taban buraya bildirir, katman `on_crud_write` ile dinler.
Dinleyen yoksa etkisizdir.
"""

from __future__ import annotations

from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from collections.abc import Callable, Iterator

_inside_crud: ContextVar[bool] = ContextVar("inside_crud", default=False)
_listener: Callable[[CrudWrite], None] | None = None


@dataclass(slots=True)
class CrudWrite:
    action: str
    resource: str | None = None
    fields: list[str] | None = None


def on_crud_write(listen: Callable[[CrudWrite], None]) -> None:
    global _listener
    _listener = listen


@contextmanager
def crud_write(name: str | None, operation: str) -> Iterator[CrudWrite]:
    """Blok hatasız biterse işlemi bildirir; `resource` ve `fields`'i blok doldurur.

    İçinde (hook) başka CRUD çalışırsa o bildirmez: kayıt en dıştaki işlemindir. `name` yoksa (loglaması kapalı modül)
    bildirim yoktur.
    """
    write = CrudWrite(f"{name}.{operation}")
    if name is None or _listener is None or _inside_crud.get():
        yield write
        return
    token = _inside_crud.set(True)
    try:
        yield write
    finally:
        _inside_crud.reset(token)
    _listener(write)


__all__ = ["CrudWrite", "crud_write", "on_crud_write"]
