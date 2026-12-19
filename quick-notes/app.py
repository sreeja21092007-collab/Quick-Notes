"""Quick Notes Flask backend with persistent SQLite3 storage."""

from __future__ import annotations

from contextlib import closing
import json
import os
import sqlite3
from typing import Any

from flask import Flask, Response, jsonify, request

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.environ.get("NOTES_DB_PATH", os.path.join(BASE_DIR, "notes.db"))
MAX_NOTE_LENGTH = 1000

app = Flask(__name__, static_folder="static", static_url_path="/static")
app.config["MAX_CONTENT_LENGTH"] = 64 * 1024  # 64 KiB request limit


def get_db_connection(db_path: str | None = None) -> sqlite3.Connection:
    """Open a SQLite connection configured to return dictionary-like rows."""
    target_path = db_path or app.config.get("DATABASE", DB_PATH)
    conn = sqlite3.connect(target_path, timeout=10.0)
    conn.row_factory = sqlite3.Row
    return conn


def init_db(db_path: str | None = None) -> None:
    """Ensure the SQLite database file and notes table exist."""
    target_path = db_path or app.config.get("DATABASE", DB_PATH)
    parent_dir = os.path.dirname(os.path.abspath(target_path))
    if parent_dir:
        os.makedirs(parent_dir, exist_ok=True)

    with closing(get_db_connection(target_path)) as conn:
        with conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS notes (
                    id INTEGER PRIMARY KEY,
                    text TEXT NOT NULL,
                    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
                )
                """
            )


def _reject_json_constant(value: str) -> Any:
    """Disallow non-standard JSON constants such as NaN and Infinity."""
    raise ValueError(f"Invalid JSON constant: {value}")


def validate_note_payload(payload: Any) -> tuple[str | None, str | None]:
    """Validate and normalize a decoded JSON payload for note creation.

    Returns a (cleaned_text, error_message) tuple.
    """
    if not isinstance(payload, dict):
        return None, "Request body must be a JSON object."

    if "text" not in payload:
        return None, "Missing required field: 'text'."

    raw_text = payload["text"]
    if not isinstance(raw_text, str):
        return None, "Field 'text' must be a string."

    cleaned_text = raw_text.strip()
    if not cleaned_text:
        return None, "Note text cannot be empty."

    if len(cleaned_text) > MAX_NOTE_LENGTH:
        return (
            None,
            f"Note text cannot exceed {MAX_NOTE_LENGTH} characters "
            f"(received {len(cleaned_text)}).",
        )

    return cleaned_text, None


def fetch_all_notes(db_path: str | None = None) -> list[dict[str, Any]]:
    """Retrieve all notes ordered from newest to oldest."""
    with closing(get_db_connection(db_path)) as conn:
        rows = conn.execute(
            """
            SELECT id, text, created_at
            FROM notes
            ORDER BY id DESC
            """
        ).fetchall()
    return [
        {
            "id": row["id"],
            "text": row["text"],
            "created_at": row["created_at"],
        }
        for row in rows
    ]


def insert_note(text: str, db_path: str | None = None) -> dict[str, Any]:
    """Insert a validated note using parameterized SQL and return the saved row."""
    with closing(get_db_connection(db_path)) as conn:
        with conn:
            cursor = conn.execute(
                "INSERT INTO notes (text) VALUES (?)",
                (text,),
            )
            note_id = cursor.lastrowid
        row = conn.execute(
            """
            SELECT id, text, created_at
            FROM notes
            WHERE id = ?
            """,
            (note_id,),
        ).fetchone()
    return {
        "id": row["id"],
        "text": row["text"],
        "created_at": row["created_at"],
    }


@app.after_request
def apply_security_headers(response: Response) -> Response:
    """Apply baseline HTTP security headers to all responses."""
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    return response


@app.route("/", methods=["GET"])
def index() -> Response:
    """Serve the Quick Notes frontend."""
    return app.send_static_file("index.html")


@app.route("/notes", methods=["GET"])
def get_notes() -> tuple[Response, int]:
    """Return all saved notes in descending order (newest first)."""
    try:
        notes = fetch_all_notes()
    except sqlite3.Error:
        return jsonify({"error": "Failed to retrieve notes from the database."}), 500
    return jsonify(notes), 200


@app.route("/notes", methods=["POST"])
def create_note() -> tuple[Response, int]:
    """Validate and persist a new note in SQLite."""
    raw_body = request.get_data(cache=True, as_text=True)
    if not raw_body or not raw_body.strip():
        return jsonify({"error": "Request body must be a valid JSON object."}), 400

    try:
        payload = json.loads(raw_body, parse_constant=_reject_json_constant)
    except (ValueError, TypeError):
        return jsonify({"error": "Request body must contain valid JSON."}), 400

    cleaned_text, error_message = validate_note_payload(payload)
    if error_message is not None or cleaned_text is None:
        return jsonify({"error": error_message or "Invalid note payload."}), 400

    try:
        note = insert_note(cleaned_text)
    except sqlite3.Error:
        return jsonify({"error": "Failed to save the note to the database."}), 500

    return jsonify(note), 201


@app.errorhandler(404)
def handle_not_found(_error: Exception) -> tuple[Response, int]:
    """Return JSON for missing API resources."""
    return jsonify({"error": "Resource not found."}), 404


@app.errorhandler(405)
def handle_method_not_allowed(_error: Exception) -> tuple[Response, int]:
    """Return JSON when an unsupported HTTP method is used."""
    return jsonify({"error": "Method not allowed."}), 405


@app.errorhandler(413)
def handle_payload_too_large(_error: Exception) -> tuple[Response, int]:
    """Return JSON when a request payload exceeds MAX_CONTENT_LENGTH."""
    return jsonify({"error": "Request body is too large."}), 413


@app.errorhandler(500)
def handle_internal_error(_error: Exception) -> tuple[Response, int]:
    """Return a generic JSON error without leaking internals."""
    return jsonify({"error": "An unexpected server error occurred."}), 500


# Initialize the database automatically when the application module loads.
init_db()


if __name__ == "__main__":
    init_db()
    debug_mode = os.environ.get("FLASK_DEBUG", "0") == "1"
    port = int(os.environ.get("PORT", "5000"))
    app.run(host="127.0.0.1", port=port, debug=debug_mode)
