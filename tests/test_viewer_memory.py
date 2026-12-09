"""Tests for persistent dashboard memory (viewer memory store + endpoints)."""

from __future__ import annotations

import json
from typing import TYPE_CHECKING

from strix.interface.viewer import memory
from strix.interface.viewer.server import serve
from tests.test_viewer import _get, _make_run, _post, _session_cookie


if TYPE_CHECKING:
    from pathlib import Path

    import pytest


def test_load_memory_defaults_when_missing(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(memory, "MEMORY_PATH", tmp_path / "dashboard-memory.json")
    loaded = memory.load_memory()
    assert loaded["last_run"] is None
    assert loaded["last_view"] is None
    assert loaded["notes"] == {}


def test_load_memory_defaults_when_corrupt(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    path = tmp_path / "dashboard-memory.json"
    path.write_text("{not json", encoding="utf-8")
    monkeypatch.setattr(memory, "MEMORY_PATH", path)
    assert memory.load_memory()["notes"] == {}


def test_save_memory_merges_and_persists(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    path = tmp_path / "nested" / "dashboard-memory.json"
    monkeypatch.setattr(memory, "MEMORY_PATH", path)

    saved = memory.save_memory(
        {"last_run": "run-a", "last_view": "issues", "notes": {"run-a": "first note"}}
    )
    assert saved["last_run"] == "run-a"
    assert saved["last_view"] == "issues"
    assert saved["notes"]["run-a"]["text"] == "first note"
    assert saved["notes"]["run-a"]["updated_at"]

    # A later partial update keeps the untouched fields and notes.
    updated = memory.save_memory({"notes": {"run-b": "second"}})
    assert updated["last_run"] == "run-a"
    assert updated["notes"]["run-a"]["text"] == "first note"
    assert updated["notes"]["run-b"]["text"] == "second"

    # Persisted on disk and readable by a fresh load.
    assert json.loads(path.read_text(encoding="utf-8"))["last_run"] == "run-a"
    assert memory.load_memory()["notes"]["run-b"]["text"] == "second"


def test_save_memory_truncates_long_notes(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(memory, "MEMORY_PATH", tmp_path / "dashboard-memory.json")
    saved = memory.save_memory({"notes": {"run-a": "x" * (memory.MAX_NOTE_CHARS + 10)}})
    assert len(saved["notes"]["run-a"]["text"]) == memory.MAX_NOTE_CHARS


def test_memory_endpoints_require_session_and_roundtrip(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    run_dir = _make_run(tmp_path, "memrun", status="completed", end_time="2026-01-01T00:00:00Z")
    assets = tmp_path / "bundle"
    assets.mkdir()
    (assets / "index.html").write_text("x", encoding="utf-8")
    monkeypatch.setattr("strix.interface.viewer.server.bundle_dir", lambda: assets)
    monkeypatch.setattr(memory, "MEMORY_PATH", tmp_path / "dashboard-memory.json")

    httpd, url, token = serve(run_dir, open_browser=False)
    try:
        cookie = _session_cookie(url, token)

        # No session: reads and writes are refused.
        status_no_cookie, _ = _post(url, "/api/memory", {"last_view": "issues"})
        assert status_no_cookie == 403

        status, body = _post(
            url,
            "/api/memory",
            {"last_run": "memrun", "last_view": "issues", "notes": {"memrun": "hello"}},
            cookie=cookie,
        )
        assert status == 200
        payload = json.loads(body)
        assert payload["ok"] is True
        assert payload["memory"]["notes"]["memrun"]["text"] == "hello"

        status, _, body = _get(f"{url}/api/memory", cookie=cookie)
        assert status == 200
        loaded = json.loads(body)
        assert loaded["last_run"] == "memrun"
        assert loaded["last_view"] == "issues"
        assert loaded["notes"]["memrun"]["text"] == "hello"
    finally:
        httpd.shutdown()
        httpd.server_close()
