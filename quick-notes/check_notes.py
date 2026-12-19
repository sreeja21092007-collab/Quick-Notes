"""Automated verification tests for the Quick Notes Flask API.

Run all checks (starts an isolated temporary Flask server and tests restart
persistence automatically):
    python3 check_notes.py

Or target an already-running server (restart test is skipped in this mode):
    python3 check_notes.py --url http://127.0.0.1:5000
"""

from __future__ import annotations

import argparse
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from typing import Any

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
APP_SCRIPT = os.path.join(BASE_DIR, "app.py")


def find_free_port() -> int:
    """Ask the OS for an unused local TCP port."""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def http_request(
    base_url: str,
    method: str,
    path: str,
    raw_body: bytes | None = None,
    content_type: str | None = "application/json",
) -> tuple[int, Any]:
    """Perform an HTTP request using Python's standard library."""
    url = f"{base_url.rstrip('/')}{path}"
    headers: dict[str, str] = {"Accept": "application/json"}
    if content_type is not None:
        headers["Content-Type"] = content_type

    req = urllib.request.Request(url, data=raw_body, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            body_text = resp.read().decode("utf-8")
            return resp.status, _parse_json_safe(body_text)
    except urllib.error.HTTPError as exc:
        body_text = exc.read().decode("utf-8")
        return exc.code, _parse_json_safe(body_text)


def _parse_json_safe(body_text: str) -> Any:
    try:
        return json.loads(body_text)
    except json.JSONDecodeError:
        return body_text


def post_json(base_url: str, payload: Any) -> tuple[int, Any]:
    raw = json.dumps(payload).encode("utf-8")
    return http_request(base_url, "POST", "/notes", raw_body=raw)


def wait_for_server(base_url: str, timeout_seconds: float = 8.0) -> None:
    """Poll GET /notes until the Flask server responds or timeout expires."""
    deadline = time.monotonic() + timeout_seconds
    last_error: Exception | None = None
    while time.monotonic() < deadline:
        try:
            status, _ = http_request(base_url, "GET", "/notes")
            if status == 200:
                return
        except Exception as exc:  # pragma: no cover - polling retry
            last_error = exc
        time.sleep(0.15)
    raise RuntimeError(f"Server did not start at {base_url} within {timeout_seconds}s: {last_error}")


def start_flask_process(db_path: str, port: int) -> subprocess.Popen[str]:
    env = os.environ.copy()
    env["NOTES_DB_PATH"] = db_path
    env["PORT"] = str(port)
    env["FLASK_DEBUG"] = "0"
    return subprocess.Popen(
        [sys.executable, APP_SCRIPT],
        cwd=BASE_DIR,
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )


def stop_flask_process(proc: subprocess.Popen[str]) -> None:
    if proc.poll() is not None:
        return
    proc.terminate()
    try:
        proc.wait(timeout=5)
    except subprocess.TimeoutExpired:
        proc.kill()
        proc.wait(timeout=5)


def assert_true(condition: bool, message: str) -> None:
    if not condition:
        raise AssertionError(message)


def run_api_checks(base_url: str) -> dict[str, Any]:
    """Run validation, creation, ordering, and length checks against base_url."""
    passed: list[str] = []

    # 1. Empty and whitespace-only notes are rejected with HTTP 400
    for bad_text in ("", "   ", "\n\t  "):
        status, data = post_json(base_url, {"text": bad_text})
        assert_true(
            status == 400 and isinstance(data, dict) and "error" in data,
            f"Expected 400 with JSON error for empty note {bad_text!r}, got {status}: {data}",
        )
    passed.append("Empty and whitespace-only notes are rejected with HTTP 400.")

    # 2. Invalid request bodies are handled correctly with HTTP 400
    invalid_raw_bodies = [
        (b"", "application/json", "empty body"),
        (b"{not valid json", "application/json", "malformed JSON"),
        (b'["a", "b"]', "application/json", "JSON array"),
        (b'"just a string"', "application/json", "JSON string"),
        (b"42", "application/json", "JSON number"),
        (b"null", "application/json", "JSON null"),
        (b"{}", "application/json", "missing text key"),
        (b'{"text": 123}', "application/json", "integer text"),
        (b'{"text": true}', "application/json", "boolean text"),
        (b'{"text": null}', "application/json", "null text"),
        (b'{"text": ["item"]}', "application/json", "list text"),
        (b'{"text": {"nested": "yes"}}', "application/json", "object text"),
        (b'{"text": NaN}', "application/json", "NaN constant"),
    ]
    for raw_body, content_type, label in invalid_raw_bodies:
        status, data = http_request(
            base_url,
            "POST",
            "/notes",
            raw_body=raw_body,
            content_type=content_type,
        )
        assert_true(
            status == 400 and isinstance(data, dict) and "error" in data,
            f"Expected 400 for {label}, got {status}: {data}",
        )
    passed.append("Invalid request bodies and non-string text values return HTTP 400.")

    # 3. Notes exceeding 1000 characters are rejected with HTTP 400
    too_long = "a" * 1001
    status, data = post_json(base_url, {"text": too_long})
    assert_true(
        status == 400 and isinstance(data, dict) and "error" in data,
        f"Expected 400 for 1001-char note, got {status}: {data}",
    )
    passed.append("Notes exceeding 1000 characters are rejected with HTTP 400.")

    # 4. Exact 1000-character note succeeds with HTTP 201
    exact_limit = "b" * 1000
    status, limit_note = post_json(base_url, {"text": exact_limit})
    assert_true(status == 201, f"Expected 201 for 1000-char note, got {status}: {limit_note}")
    assert_true(
        len(limit_note["text"]) == 1000,
        "Expected saved 1000-char note text to preserve full length.",
    )
    passed.append("A 1000-character note is accepted at the exact limit with HTTP 201.")

    # 5. Valid notes are saved (whitespace trimmed, HTML preserved safely as text)
    status_1, note_1 = post_json(base_url, {"text": "  Buy notebook  "})
    assert_true(status_1 == 201, f"Expected 201 for first valid note, got {status_1}: {note_1}")
    assert_true(
        note_1.get("text") == "Buy notebook",
        f"Expected trimmed text 'Buy notebook', got {note_1.get('text')!r}",
    )
    assert_true(
        isinstance(note_1.get("id"), int) and isinstance(note_1.get("created_at"), str),
        f"Expected integer id and string created_at, got {note_1}",
    )

    xss_sample = "<script>alert('xss')</script> & check SQL ' OR 1=1; --"
    status_2, note_2 = post_json(base_url, {"text": xss_sample})
    assert_true(status_2 == 201, f"Expected 201 for second valid note, got {status_2}: {note_2}")
    assert_true(
        note_2.get("text") == xss_sample,
        "Expected literal text to be stored safely without SQL or HTML corruption.",
    )
    passed.append("Valid notes are saved with HTTP 201, trimmed, and returned with id/text/created_at.")

    # 6. Notes are returned newest first
    status_list, notes = http_request(base_url, "GET", "/notes")
    assert_true(status_list == 200, f"Expected 200 from GET /notes, got {status_list}")
    assert_true(isinstance(notes, list) and len(notes) >= 3, f"Expected list of >=3 notes, got {notes}")
    ids = [n["id"] for n in notes]
    assert_true(ids == sorted(ids, reverse=True), f"Expected descending ID order, got {ids}")
    assert_true(
        notes[0]["id"] == note_2["id"] and notes[1]["id"] == note_1["id"],
        f"Expected newest note first, got top two: {notes[:2]}",
    )
    passed.append("GET /notes returns notes ordered newest first.")

    return {"passed": passed, "latest_note": note_2}


def main() -> int:
    parser = argparse.ArgumentParser(description="Verify the Quick Notes Flask API.")
    parser.add_argument(
        "--url",
        default=None,
        help="Optional URL of an already-running Flask server (skips restart test).",
    )
    args = parser.parse_args()

    try:
        if args.url:
            print(f"Running checks against existing server: {args.url}")
            results = run_api_checks(args.url)
            for item in results["passed"]:
                print(f"[PASS] {item}")
            print("[SKIP] Server restart persistence test skipped when using --url.")
            print("\nAll executed API checks passed.")
            return 0

        with tempfile.TemporaryDirectory(prefix="quick_notes_test_") as temp_dir:
            db_path = os.path.join(temp_dir, "notes.db")
            port = find_free_port()
            base_url = f"http://127.0.0.1:{port}"

            proc = start_flask_process(db_path, port)
            try:
                wait_for_server(base_url)
                results = run_api_checks(base_url)
                latest_note = results["latest_note"]
            finally:
                stop_flask_process(proc)

            for item in results["passed"]:
                print(f"[PASS] {item}")

            # 7. Restart Flask server against the same SQLite file to verify persistence
            assert_true(
                os.path.exists(db_path),
                f"Expected SQLite database file to be created at {db_path}.",
            )
            restart_port = find_free_port()
            restart_url = f"http://127.0.0.1:{restart_port}"
            proc_after = start_flask_process(db_path, restart_port)
            try:
                wait_for_server(restart_url)
                status_after, notes_after = http_request(restart_url, "GET", "/notes")
                assert_true(
                    status_after == 200 and isinstance(notes_after, list),
                    f"Expected 200 and note list after restart, got {status_after}: {notes_after}",
                )
                assert_true(
                    any(
                        n["id"] == latest_note["id"] and n["text"] == latest_note["text"]
                        for n in notes_after
                    ),
                    "Saved note was not found after restarting the Flask server.",
                )
            finally:
                stop_flask_process(proc_after)

            print("[PASS] Notes remain persisted in SQLite after restarting the Flask server.")
            print("\nAll Quick Notes verification tests passed.")
            return 0
    except AssertionError as exc:
        print(f"[FAIL] {exc}", file=sys.stderr)
        return 1
    except Exception as exc:
        print(f"[ERROR] {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
