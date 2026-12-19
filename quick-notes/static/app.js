"use strict";

(() => {
  const API_ENDPOINT = "/notes";
  const MAX_NOTE_LENGTH = 1000;
  const WARNING_THRESHOLD = 850;
  const FEEDBACK_AUTO_HIDE_MS = 4500;

  const form = document.getElementById("note-form");
  const textarea = document.getElementById("note-input");
  const saveButton = document.getElementById("save-button");
  const saveButtonLabel = document.getElementById("save-button-label");
  const charCounter = document.getElementById("char-counter");
  const headerCount = document.getElementById("header-count");
  const feedbackBanner = document.getElementById("feedback-banner");
  const feedbackIcon = document.getElementById("feedback-icon");
  const feedbackMessage = document.getElementById("feedback-message");
  const feedbackDismiss = document.getElementById("feedback-dismiss");
  const loadingState = document.getElementById("loading-state");
  const errorState = document.getElementById("error-state");
  const errorStateMessage = document.getElementById("error-state-message");
  const retryButton = document.getElementById("retry-button");
  const emptyState = document.getElementById("empty-state");
  const notesList = document.getElementById("notes-list");

  let isSubmitting = false;
  let feedbackTimerId = null;

  /**
   * Perform a JSON HTTP request using the Fetch API and return parsed data.
   * Throws an Error with a user-facing message for non-OK or invalid responses.
   */
  async function apiRequest(url, options = {}) {
    const headers = {
      Accept: "application/json",
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(options.headers || {}),
    };

    let response;
    try {
      response = await fetch(url, { ...options, headers });
    } catch (_networkError) {
      throw new Error("Could not reach the server. Please confirm Flask is running.");
    }

    let data = null;
    try {
      data = await response.json();
    } catch (_parseError) {
      data = null;
    }

    if (!response.ok) {
      const serverMessage =
        data && typeof data.error === "string" ? data.error : "";
      throw new Error(
        serverMessage || `Request failed with status ${response.status}.`
      );
    }

    return data;
  }

  /**
   * Parse SQLite CURRENT_TIMESTAMP ("YYYY-MM-DD HH:MM:SS" in UTC) into a local
   * readable date and time string.
   */
  function formatTimestamp(rawTimestamp) {
    if (typeof rawTimestamp !== "string" || !rawTimestamp.trim()) {
      return "Date unavailable";
    }

    const normalized = rawTimestamp.includes("T")
      ? rawTimestamp
      : `${rawTimestamp.replace(" ", "T")}Z`;
    const parsedDate = new Date(normalized);

    if (Number.isNaN(parsedDate.getTime())) {
      return rawTimestamp;
    }

    return new Intl.DateTimeFormat(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(parsedDate);
  }

  function updateNoteCount(count) {
    headerCount.textContent = count === 1 ? "1 note" : `${count} notes`;
  }

  function updateCharCounter() {
    const trimmedLength = textarea.value.trim().length;
    charCounter.textContent = `${trimmedLength} / ${MAX_NOTE_LENGTH}`;
    charCounter.classList.toggle(
      "is-warning",
      trimmedLength >= WARNING_THRESHOLD && trimmedLength <= MAX_NOTE_LENGTH
    );
    charCounter.classList.toggle("is-error", trimmedLength > MAX_NOTE_LENGTH);
  }

  function clearFeedback() {
    if (feedbackTimerId !== null) {
      window.clearTimeout(feedbackTimerId);
      feedbackTimerId = null;
    }
    feedbackBanner.hidden = true;
    feedbackBanner.classList.remove("is-success", "is-error");
    feedbackIcon.textContent = "";
    feedbackMessage.textContent = "";
  }

  function showFeedback(type, message) {
    clearFeedback();
    const isSuccess = type === "success";
    feedbackBanner.classList.add(isSuccess ? "is-success" : "is-error");
    feedbackBanner.setAttribute("role", isSuccess ? "status" : "alert");
    feedbackIcon.textContent = isSuccess ? "✓" : "!";
    feedbackMessage.textContent = message;
    feedbackBanner.hidden = false;

    if (isSuccess) {
      feedbackTimerId = window.setTimeout(clearFeedback, FEEDBACK_AUTO_HIDE_MS);
    }
  }

  function setSubmitting(submitting) {
    isSubmitting = submitting;
    saveButton.disabled = submitting;
    textarea.disabled = submitting;
    saveButton.classList.toggle("is-loading", submitting);
    saveButtonLabel.textContent = submitting ? "Saving..." : "Save";
  }

  function setViewState(state, message = "") {
    loadingState.hidden = state !== "loading";
    errorState.hidden = state !== "error";
    emptyState.hidden = state !== "empty";
    notesList.hidden = state !== "list";

    if (state === "error" && message) {
      errorStateMessage.textContent = message;
    }
  }

  /**
   * Build a single note card element using safe DOM APIs (textContent only).
   */
  function createNoteElement(note, highlightNew = false) {
    const item = document.createElement("li");
    item.className = highlightNew ? "note-card is-new" : "note-card";

    const textElement = document.createElement("p");
    textElement.className = "note-text";
    textElement.textContent = typeof note.text === "string" ? note.text : "";

    const footer = document.createElement("div");
    footer.className = "note-footer";

    const timestamp = document.createElement("time");
    timestamp.className = "note-timestamp";
    if (typeof note.created_at === "string") {
      timestamp.setAttribute("datetime", note.created_at);
    }
    timestamp.textContent = formatTimestamp(note.created_at);

    footer.appendChild(timestamp);
    item.appendChild(textElement);
    item.appendChild(footer);

    return item;
  }

  function renderNotes(notes, newestNoteId = null) {
    notesList.replaceChildren();
    updateNoteCount(notes.length);

    if (notes.length === 0) {
      setViewState("empty");
      return;
    }

    const fragment = document.createDocumentFragment();
    for (const note of notes) {
      const isNew = newestNoteId !== null && note.id === newestNoteId;
      fragment.appendChild(createNoteElement(note, isNew));
    }

    notesList.appendChild(fragment);
    setViewState("list");
  }

  async function loadNotes({ showSkeleton = true } = {}) {
    if (showSkeleton) {
      setViewState("loading");
    }

    try {
      const notes = await apiRequest(API_ENDPOINT, { method: "GET" });
      if (!Array.isArray(notes)) {
        throw new Error("Server returned an unexpected notes response.");
      }
      renderNotes(notes);
    } catch (error) {
      updateNoteCount(0);
      setViewState(
        "error",
        error instanceof Error
          ? error.message
          : "Unable to load saved notes right now."
      );
    }
  }

  async function handleSaveNote(event) {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }

    clearFeedback();

    const cleanedText = textarea.value.trim();
    if (!cleanedText) {
      showFeedback("error", "Please enter a note before saving.");
      textarea.focus();
      return;
    }

    if (cleanedText.length > MAX_NOTE_LENGTH) {
      showFeedback(
        "error",
        `Notes cannot exceed ${MAX_NOTE_LENGTH} characters (currently ${cleanedText.length}).`
      );
      textarea.focus();
      return;
    }

    setSubmitting(true);

    try {
      const savedNote = await apiRequest(API_ENDPOINT, {
        method: "POST",
        body: JSON.stringify({ text: cleanedText }),
      });

      textarea.value = "";
      updateCharCounter();

      const newElement = createNoteElement(savedNote, true);
      if (notesList.hidden) {
        notesList.replaceChildren(newElement);
        setViewState("list");
      } else {
        notesList.prepend(newElement);
      }

      updateNoteCount(notesList.children.length);
      showFeedback("success", "Note saved successfully.");
      textarea.focus();
    } catch (error) {
      showFeedback(
        "error",
        error instanceof Error
          ? error.message
          : "Failed to save note. Please try again."
      );
    } finally {
      setSubmitting(false);
    }
  }

  form.addEventListener("submit", handleSaveNote);
  textarea.addEventListener("input", () => {
    updateCharCounter();
    if (!feedbackBanner.hidden && feedbackBanner.classList.contains("is-error")) {
      clearFeedback();
    }
  });
  textarea.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      form.requestSubmit();
    }
  });
  feedbackDismiss.addEventListener("click", clearFeedback);
  retryButton.addEventListener("click", () => {
    loadNotes({ showSkeleton: true });
  });

  updateCharCounter();
  loadNotes({ showSkeleton: true });
})();
