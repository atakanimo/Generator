"""stdlib `logging` + structlog → konsol ve JSONL. API ve worker açılışta `configure_logging` çağırır."""

from __future__ import annotations

import logging
import traceback

import structlog

from .jsonl import append_line, log_line
from .sanitize import sanitize_for_log
from .settings import assert_logging_env

_LEVELS = {"DEBUG": "debug", "INFO": "info", "WARNING": "warn", "ERROR": "error", "CRITICAL": "fatal"}
_LINE_FIELDS = ("event", "requestId", "userId", "job", "correlationId", "channel")
# `extra` olmayan (LogRecord'un kendi) alanlar `meta`'ya girmez.
_RECORD_FIELDS = frozenset(vars(logging.makeLogRecord({}))) | {"message", "asctime", "taskName"}


class JsonlHandler(logging.Handler):
    """Kök logger'dan JSONL'e. Kendi handler'larını kuran süreç (ör. worker) sıfırlarken bunu bırakır."""

    def __init__(self, category: str) -> None:
        super().__init__()
        self._category = category

    def emit(self, record: logging.LogRecord) -> None:
        extra = {k: v for k, v in vars(record).items() if k not in _RECORD_FIELDS}
        fields = {name: extra.pop(name) for name in _LINE_FIELDS if name in extra}
        fields.setdefault("requestId", structlog.contextvars.get_contextvars().get("trace_id"))
        extra.pop("trace_id", None)
        meta = {"logger": record.name, **sanitize_for_log(extra)}
        if record.exc_info and record.exc_info[1]:
            meta["exception"] = "".join(traceback.format_exception(record.exc_info[1]))
        append_line(
            log_line(
                level=_LEVELS.get(record.levelname, "info"),
                message=record.getMessage(),
                category=self._category,
                meta=meta,
                **fields,
            )
        )


def configure_logging(category: str = "app") -> None:
    """`category`: `app` (API) ya da `job` (worker); dosyayı belirler. Geçersiz saklama süresi burada fırlatılır."""
    assert_logging_env()
    console = logging.StreamHandler()
    console.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(name)s %(message)s"))
    root = logging.getLogger()
    root.handlers.clear()
    root.setLevel(logging.INFO)
    root.addHandler(JsonlHandler(category))
    root.addHandler(console)
    # Giden her isteği tam URL'siyle (sorgudaki anahtar dahil) INFO yazar.
    for noisy in ("httpx", "httpcore"):
        logging.getLogger(noisy).setLevel(logging.WARNING)
    structlog.configure(
        processors=[
            structlog.contextvars.merge_contextvars,
            structlog.stdlib.filter_by_level,
            structlog.stdlib.render_to_log_kwargs,
        ],
        wrapper_class=structlog.stdlib.BoundLogger,
        logger_factory=structlog.stdlib.LoggerFactory(),
        cache_logger_on_first_use=False,
    )
