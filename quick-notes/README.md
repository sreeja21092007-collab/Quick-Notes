# Quick Notes

A minimal, responsive full-stack web application for writing, saving, and viewing persistent notes. Built with **Python Flask**, **SQLite3**, **HTML5**, **CSS3**, and **Vanilla JavaScript** using the Fetch API.

## Project Overview

Quick Notes lets users capture short notes (up to 1,000 characters), persist them permanently in a local SQLite database (`notes.db`), and immediately view saved notes in newest-first order without reloading the page.

## Features

- Create and save notes asynchronously via the Fetch API (no page reloads).
- Immediate UI updates with newest notes displayed first.
- Automatic clearing of the input textarea after a successful save.
- Duplicate submission protection with a loading state while saving.
- Keyboard shortcut support (`Ctrl+Enter` / `Cmd+Enter`) to submit notes quickly.
- Live character counter (`0 / 1000`) with clear warning and limit feedback.
- Inline success and error feedback banners with accessible status roles.
- Clean empty, loading, and retryable error states.
- Safe rendering with `textContent` (never `innerHTML`) to prevent XSS.
- Strict backend request validation and parameterized SQLite queries.
- Responsive layout across desktop, tablet, and mobile viewports.

## Technology Stack

- **Frontend:** HTML5, CSS3, Vanilla JavaScript (Fetch API)
- **Backend:** Python 3.10+, Flask
- **Database:** SQLite3

## Project Folder Structure

```text
quick-notes/
├── app.py              # Flask server, REST API endpoints, and SQLite initialization
├── requirements.txt    # Python dependency specification (Flask)
├── notes.db            # SQLite database (created automatically on startup)
├── check_notes.py      # Automated API & restart-persistence verification script
├── README.md           # Project documentation
└── static/
    ├── index.html      # Semantic HTML5 layout
    ├── style.css       # Responsive stylesheet
    └── app.js          # Fetch API client and safe DOM rendering
```

## Installation

1. Open a terminal inside the `quick-notes/` directory:

   ```bash
   cd quick-notes
   ```

2. Create and activate a virtual environment:

   - **macOS / Linux:**
     ```bash
     python3 -m venv .venv
     source .venv/bin/activate
     ```
   - **Windows (PowerShell):**
     ```powershell
     python -m venv .venv
     .venv\Scripts\Activate.ps1
     ```

3. Install dependencies:

   ```bash
   pip install -r requirements.txt
   ```

## Running the Application

Start the Flask development server:

```bash
python app.py
```

By default, the server starts at:

```text
http://127.0.0.1:5000
```

The `notes.db` SQLite database and `notes` table are created automatically in the same directory as `app.py`.

## API Documentation

### `GET /notes`

Retrieves all saved notes ordered from newest to oldest (`ORDER BY id DESC`).

- **Success Response:** `200 OK`
  ```json
  [
    {
      "id": 2,
      "text": "Review Flask validation rules",
      "created_at": "2026-12-18 14:32:10"
    },
    {
      "id": 1,
      "text": "Buy notebook",
      "created_at": "2026-12-18 14:30:05"
    }
  ]
  ```

### `POST /notes`

Validates and saves a new note.

- **Request Headers:** `Content-Type: application/json`
- **Request Body:**
  ```json
  {
    "text": "Buy notebook"
  }
  ```
- **Validation Rules:**
  - Request body must be valid JSON and represent a JSON object (`{ ... }`).
  - Non-standard JSON constants (`NaN`, `Infinity`) are rejected.
  - Field `text` is required and must be a string.
  - Leading and trailing whitespace is trimmed before validation and storage.
  - Empty or whitespace-only notes are rejected.
  - Notes longer than 1,000 characters (after trimming) are rejected.
- **Success Response:** `201 Created`
  ```json
  {
    "id": 1,
    "text": "Buy notebook",
    "created_at": "2026-12-18 14:30:05"
  }
  ```
- **Validation Error Response:** `400 Bad Request`
  ```json
  {
    "error": "Note text cannot be empty."
  }
  ```

## Database Structure

SQLite file: `notes.db` (stored alongside `app.py`).

```sql
CREATE TABLE IF NOT EXISTS notes (
    id INTEGER PRIMARY KEY,
    text TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
```

All database queries use parameterized `?` placeholders via Python's `sqlite3` module to prevent SQL injection.

## Testing

With the virtual environment activated and Flask installed, run the automated test script:

```bash
python check_notes.py
```

`check_notes.py` uses Python's standard library to start an isolated temporary Flask server and verify:

1. Empty and whitespace-only notes are rejected with HTTP `400`.
2. Invalid request bodies (empty body, malformed JSON, arrays, strings, numbers, `null`, missing `text`, non-string `text`, `NaN`) return HTTP `400`.
3. Notes exceeding 1,000 characters are rejected with HTTP `400`, while a 1,000-character note succeeds with HTTP `201`.
4. Valid notes are trimmed, saved with HTTP `201`, and preserve literal HTML/SQL characters safely.
5. `GET /notes` returns notes newest first.
6. Notes persist across a full Flask server restart against the same `notes.db` file.

To test against an already-running server instead (skipping the restart check):

```bash
python check_notes.py --url http://127.0.0.1:5000
```

## Key Learning Outcomes

- Designing and implementing RESTful API endpoints (`GET` / `POST`) with Flask.
- Performing safe, parameterized SQLite3 operations with automatic schema initialization.
- Applying strict server-side input validation and consistent JSON error handling.
- Connecting a Vanilla JavaScript frontend to a Python backend using the asynchronous Fetch API.
- Preventing XSS by rendering user-supplied content exclusively with `textContent`.
- Building accessible, responsive UI states (loading, empty, success, and error) without external frontend frameworks.
