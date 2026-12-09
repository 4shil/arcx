"""Persistent dashboard memory for the local viewer.

Stores the operator's dashboard state on disk so it survives restarts:
the last opened run and view, plus free-form notes keyed by run name.

State lives in ``~/.arcx/dashboard-memory.json``. The file is written
atomically (temp file + replace); a missing or corrupt file reads back
as empty defaults rather than failing the viewer.
"""

from __future__ import annotations

import json
import logging
import tempfile
import threading
from datetime import UTC, datetime
from pathlib import Path
from typing import Any


logger = logging.getLogger(__name__)

MEMORY_PATH = Path.home() / ".arcx" / "dashboard-memory.json"

_LOCK = threading.Lock()

_MAX_RUN_CHARS = 200
_MAX_VIEW_CHARS = 64
MAX_NOTE_CHARS = 20_000


def _defaults() -> dict[str, Any]:
    return {
        "version": 1,
        "last_run": None,
        "last_view": None,
        "notes": {},
        "updated_at": None,
    }


def _clean_str(value: object, max_chars: int) -> str | None:
    if not isinstance(value, str):
        return None
    cleaned = value.strip()[:max_chars]
    return cleaned or None


def _clean_notes(raw: object) -> dict[str, Any]:
    notes: dict[str, Any] = {}
    if not isinstance(raw, dict):
        return notes
    for run_name, entry in raw.items():
        key = _clean_str(run_name, _MAX_RUN_CHARS)
        if key is None:
            continue
        if isinstance(entry, dict):
            text = entry.get("text")
            updated_at = entry.get("updated_at")
        else:
            text = entry
            updated_at = None
        if not isinstance(text, str):
            continue
        notes[key] = {
            "text": text[:MAX_NOTE_CHARS],
            "updated_at": updated_at if isinstance(updated_at, str) else None,
        }
    return notes


def load_memory() -> dict[str, Any]:
    """Return the stored dashboard memory, or empty defaults when absent/corrupt."""
    try:
        data = json.loads(MEMORY_PATH.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return _defaults()
    if not isinstance(data, dict):
        return _defaults()
    return {
        "version": 1,
        "last_run": _clean_str(data.get("last_run"), _MAX_RUN_CHARS),
        "last_view": _clean_str(data.get("last_view"), _MAX_VIEW_CHARS),
        "notes": _clean_notes(data.get("notes")),
        "updated_at": data.get("updated_at") if isinstance(data.get("updated_at"), str) else None,
    }


def save_memory(updates: dict[str, Any]) -> dict[str, Any]:
    """Merge ``updates`` (last_run / last_view / notes) into the stored memory.

    Only keys present in ``updates`` change; notes values are plain strings
    (the per-run note text). Returns the full merged memory after writing.
    """
    now = datetime.now(UTC).isoformat()
    with _LOCK:
        memory = load_memory()
        if "last_run" in updates:
            memory["last_run"] = _clean_str(updates.get("last_run"), _MAX_RUN_CHARS)
        if "last_view" in updates:
            memory["last_view"] = _clean_str(updates.get("last_view"), _MAX_VIEW_CHARS)
        raw_notes = updates.get("notes")
        if isinstance(raw_notes, dict):
            for run_name, text in raw_notes.items():
                key = _clean_str(run_name, _MAX_RUN_CHARS)
                if key is None or not isinstance(text, str):
                    continue
                memory["notes"][key] = {"text": text[:MAX_NOTE_CHARS], "updated_at": now}
        memory["updated_at"] = now
        _write(memory)
        return memory


def _write(memory: dict[str, Any]) -> None:
    parent = MEMORY_PATH.parent
    parent.mkdir(parents=True, exist_ok=True)
    payload = json.dumps(memory, indent=2, sort_keys=True)
    tmp_path: Path | None = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="w",
            encoding="utf-8",
            dir=parent,
            prefix=".dashboard-memory-",
            suffix=".tmp",
            delete=False,
        ) as handle:
            tmp_path = Path(handle.name)
            handle.write(payload)
        tmp_path.replace(MEMORY_PATH)
    except OSError:
        logger.exception("failed to persist dashboard memory to %s", MEMORY_PATH)
        if tmp_path is not None:
            tmp_path.unlink(missing_ok=True)
        raise


__all__ = ["MAX_NOTE_CHARS", "MEMORY_PATH", "load_memory", "save_memory"]
