"""Tests for the /api/runs payload and the ?run= resolver (pure functions)."""

from __future__ import annotations

import json
import os
import time
from typing import TYPE_CHECKING

from strix.interface.viewer.server import build_runs_payload, resolve_run_dir


if TYPE_CHECKING:
    from pathlib import Path


def _make_run(
    base: Path,
    name: str,
    *,
    severity: str = "high",
    status: str = "completed",
    end_time: str | None = "2026-01-01T00:10:00Z",
    llm_usage: dict[str, object] | None = None,
) -> Path:
    run_dir = base / "strix_runs" / name
    run_dir.mkdir(parents=True)
    record: dict[str, object] = {
        "run_name": name,
        "targets_info": [{"original": f"https://{name}.example.com"}],
        "scan_mode": "deep",
        "status": status,
        "start_time": "2026-01-01T00:00:00Z",
        "end_time": end_time,
    }
    if llm_usage is not None:
        record["llm_usage"] = llm_usage
    (run_dir / "run.json").write_text(json.dumps(record), encoding="utf-8")
    (run_dir / "vulnerabilities.json").write_text(
        json.dumps([{"title": "v", "severity": severity}]), encoding="utf-8"
    )
    return run_dir


def test_runs_payload_lists_every_local_run(tmp_path: Path) -> None:
    base = tmp_path / "strix_runs"
    _make_run(tmp_path, "alpha", severity="critical")
    _make_run(tmp_path, "beta", severity="info")

    payload = build_runs_payload(base)
    assert payload["locked"] is False
    assert payload["count"] == 2
    assert len(payload["runs"]) == 2
    entry = next(r for r in payload["runs"] if r["name"] == "alpha")
    assert entry["target"] == "https://alpha.example.com"
    assert entry["severity_counts"]["critical"] == 1
    # "info" folds into low, matching the SPA's bucketing.
    beta = next(r for r in payload["runs"] if r["name"] == "beta")
    assert beta["severity_counts"]["low"] == 1


def test_runs_payload_entry_includes_usage_and_duration(tmp_path: Path) -> None:
    base = tmp_path / "strix_runs"
    _make_run(
        tmp_path,
        "alpha",
        llm_usage={"cost": 1.25, "total_tokens": 42000, "requests": 7, "agents": [{"big": "x"}]},
    )

    payload = build_runs_payload(base)
    entry = payload["runs"][0]
    assert entry["duration_seconds"] == 600
    assert entry["cost"] == 1.25
    assert entry["total_tokens"] == 42000
    assert entry["requests"] == 7
    assert entry["targets_count"] == 1
    assert entry["live"] is False


def test_runs_payload_marks_only_fresh_running_records_live(tmp_path: Path) -> None:
    base = tmp_path / "strix_runs"
    fresh = _make_run(tmp_path, "fresh", status="running", end_time=None)
    stale = _make_run(tmp_path, "stale", status="running", end_time=None)
    # A dead process leaves a stale "running" record with an old mtime.
    old = time.time() - 86_400
    os.utime(stale / "run.json", (old, old))
    assert fresh is not None

    payload = build_runs_payload(base)
    by_name = {r["name"]: r for r in payload["runs"]}
    assert by_name["fresh"]["live"] is True
    assert by_name["stale"]["live"] is False


def test_runs_payload_empty_base(tmp_path: Path) -> None:
    payload = build_runs_payload(tmp_path / "strix_runs")
    assert payload == {"locked": False, "count": 0, "runs": []}


def test_resolve_run_dir_defaults_when_absent(tmp_path: Path) -> None:
    base = tmp_path / "strix_runs"
    default = _make_run(tmp_path, "alpha")
    assert resolve_run_dir(base, None, default) == default
    assert resolve_run_dir(base, "", default) == default


def test_resolve_run_dir_valid_named_run(tmp_path: Path) -> None:
    base = tmp_path / "strix_runs"
    default = _make_run(tmp_path, "alpha")
    other = _make_run(tmp_path, "beta")
    assert resolve_run_dir(base, "beta", default) == other


def test_resolve_run_dir_rejects_unknown_and_traversal(tmp_path: Path) -> None:
    base = tmp_path / "strix_runs"
    default = _make_run(tmp_path, "alpha")
    secret = tmp_path / "secret"
    secret.mkdir()
    (secret / "run.json").write_text("{}", encoding="utf-8")

    assert resolve_run_dir(base, "nope", default) is None
    assert resolve_run_dir(base, "../secret", default) is None
    assert resolve_run_dir(base, "../../etc", default) is None
