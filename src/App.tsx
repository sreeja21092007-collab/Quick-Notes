import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Check, Copy, FileCode2, FileText, Terminal, Trash2 } from 'lucide-react';

import appPy from '../quick-notes/app.py?raw';
import requirementsTxt from '../quick-notes/requirements.txt?raw';
import checkNotesPy from '../quick-notes/check_notes.py?raw';
import readmeMd from '../quick-notes/README.md?raw';
import staticIndexHtml from '../quick-notes/static/index.html?raw';
import staticStyleCss from '../quick-notes/static/style.css?raw';
import staticAppJs from '../quick-notes/static/app.js?raw';

type TabKey = 'preview' | 'files' | 'guide';

interface PreviewNote {
  id: number;
  text: string;
  created_at: string;
}

interface ProjectFile {
  path: string;
  language: string;
  summary: string;
  content: string;
}

const MAX_NOTE_LENGTH = 1000;
const WARNING_THRESHOLD = 850;
const STORAGE_KEY = 'quick_notes_browser_preview_v1';

const PROJECT_FILES: ProjectFile[] = [
  {
    path: 'quick-notes/app.py',
    language: 'Python',
    summary: 'Flask server, REST endpoints (GET /notes, POST /notes), validation, and SQLite3 init.',
    content: appPy,
  },
  {
    path: 'quick-notes/static/index.html',
    language: 'HTML5',
    summary: 'Semantic markup for the note composer, feedback banner, and Saved Notes list.',
    content: staticIndexHtml,
  },
  {
    path: 'quick-notes/static/style.css',
    language: 'CSS3',
    summary: 'Responsive stylesheet with neutral surfaces, cobalt accent, and subtle transitions.',
    content: staticStyleCss,
  },
  {
    path: 'quick-notes/static/app.js',
    language: 'JavaScript',
    summary: 'Fetch API helper, safe textContent rendering, loading states, and validation.',
    content: staticAppJs,
  },
  {
    path: 'quick-notes/check_notes.py',
    language: 'Python',
    summary: 'Automated verification suite covering validation, ordering, and restart persistence.',
    content: checkNotesPy,
  },
  {
    path: 'quick-notes/requirements.txt',
    language: 'Text',
    summary: 'Flask dependency pin for local Python installation.',
    content: requirementsTxt,
  },
  {
    path: 'quick-notes/README.md',
    language: 'Markdown',
    summary: 'Complete setup, API contract, database schema, and testing documentation.',
    content: readmeMd,
  },
];

function formatSqlTimestamp(date: Date): string {
  return date.toISOString().slice(0, 19).replace('T', ' ');
}

function formatReadableTimestamp(raw: string): string {
  const normalized = raw.includes('T') ? raw : `${raw.replace(' ', 'T')}Z`;
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) {
    return raw;
  }
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(parsed);
}

function loadStoredNotes(): PreviewNote[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter(
      (item): item is PreviewNote =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as PreviewNote).id === 'number' &&
        typeof (item as PreviewNote).text === 'string' &&
        typeof (item as PreviewNote).created_at === 'string',
    );
  } catch {
    return [];
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('preview');

  // Preview state mirroring quick-notes/static/app.js behavior
  const [notes, setNotes] = useState<PreviewNote[]>(() => loadStoredNotes());
  const [inputText, setInputText] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);

  // Code browser state
  const [selectedPath, setSelectedPath] = useState(PROJECT_FILES[0].path);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(notes));
    } catch {
      // Ignore storage quota errors in preview mode.
    }
  }, [notes]);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  const selectedFile = PROJECT_FILES.find((f) => f.path === selectedPath) ?? PROJECT_FILES[0];
  const trimmedLength = inputText.trim().length;

  function showBanner(type: 'success' | 'error', message: string) {
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = null;
    }
    setFeedback({ type, message });
    if (type === 'success') {
      feedbackTimerRef.current = window.setTimeout(() => {
        setFeedback(null);
        feedbackTimerRef.current = null;
      }, 4500);
    }
  }

  function handleSave(event: FormEvent) {
    event.preventDefault();
    if (isSaving) {
      return;
    }

    const cleaned = inputText.trim();
    if (!cleaned) {
      showBanner('error', 'Please enter a note before saving.');
      textareaRef.current?.focus();
      return;
    }

    if (cleaned.length > MAX_NOTE_LENGTH) {
      showBanner(
        'error',
        `Notes cannot exceed ${MAX_NOTE_LENGTH} characters (currently ${cleaned.length}).`,
      );
      textareaRef.current?.focus();
      return;
    }

    setIsSaving(true);
    window.setTimeout(() => {
      const nextId = notes.length > 0 ? Math.max(...notes.map((n) => n.id)) + 1 : 1;
      const created: PreviewNote = {
        id: nextId,
        text: cleaned,
        created_at: formatSqlTimestamp(new Date()),
      };
      setNotes((prev) => [created, ...prev]);
      setInputText('');
      setIsSaving(false);
      showBanner('success', 'Note saved successfully.');
      textareaRef.current?.focus();
    }, 180);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  }

  async function copyText(id: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      window.setTimeout(() => {
        setCopiedId((current) => (current === id ? null : current));
      }, 1800);
    } catch {
      // Clipboard may be restricted in some sandboxed frames.
    }
  }

  return (
    <div className="min-h-screen bg-[#f5f6f8] text-[#111827] flex flex-col">
      <header className="bg-white border-b border-[#e4e7ec]">
        <div className="max-w-5xl mx-auto px-5 h-16 flex items-center justify-between gap-8">
          <span className="text-lg font-bold tracking-tight text-[#111827] whitespace-nowrap shrink-0">
            Quick Notes
          </span>

          <nav className="flex items-center gap-6" aria-label="Workspace sections">
            <button
              type="button"
              onClick={() => setActiveTab('preview')}
              className={`text-sm font-medium whitespace-nowrap shrink-0 pb-0.5 border-b-2 transition-colors cursor-pointer ${
                activeTab === 'preview'
                  ? 'border-[#1d4ed8] text-[#111827]'
                  : 'border-transparent text-[#6b7280] hover:text-[#111827]'
              }`}
            >
              Live Preview
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('files')}
              className={`text-sm font-medium whitespace-nowrap shrink-0 pb-0.5 border-b-2 transition-colors cursor-pointer ${
                activeTab === 'files'
                  ? 'border-[#1d4ed8] text-[#111827]'
                  : 'border-transparent text-[#6b7280] hover:text-[#111827]'
              }`}
            >
              Project Files
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('guide')}
              className={`text-sm font-medium whitespace-nowrap shrink-0 pb-0.5 border-b-2 transition-colors cursor-pointer ${
                activeTab === 'guide'
                  ? 'border-[#1d4ed8] text-[#111827]'
                  : 'border-transparent text-[#6b7280] hover:text-[#111827]'
              }`}
            >
              Run &amp; Test
            </button>
          </nav>

          <span className="hidden sm:inline text-xs font-mono text-[#6b7280] whitespace-nowrap shrink-0">
            Flask · SQLite3
          </span>
        </div>
      </header>

      <main className="flex-1 w-full">
        {activeTab === 'preview' && (
          <div className="max-w-[720px] mx-auto px-5 pt-10 pb-14">
            <div className="flex items-end justify-between gap-4 pb-6 mb-7 border-b border-[#e4e7ec]">
              <div>
                <h1 className="text-3xl font-bold tracking-tight text-[#111827] leading-tight">
                  Quick Notes
                </h1>
                <p className="mt-1.5 text-[15px] text-[#4b5563]">
                  Capture thoughts and keep them saved in one place.
                </p>
              </div>
              <span className="font-mono text-[13px] text-[#6b7280] tabular-nums whitespace-nowrap shrink-0 pb-1">
                {notes.length === 1 ? '1 note' : `${notes.length} notes`}
              </span>
            </div>

            <section
              className="bg-white border border-[#e4e7ec] rounded-[14px] p-5 shadow-[0_1px_2px_rgba(17,24,39,0.04)]"
              aria-labelledby="preview-composer-heading"
            >
              <h2 id="preview-composer-heading" className="sr-only">
                Write a new note
              </h2>
              <form onSubmit={handleSave} noValidate>
                <label
                  htmlFor="preview-note-input"
                  className="block text-[13px] font-semibold text-[#111827] mb-2.5"
                >
                  New note
                </label>
                <textarea
                  ref={textareaRef}
                  id="preview-note-input"
                  rows={4}
                  maxLength={1050}
                  disabled={isSaving}
                  value={inputText}
                  onChange={(e) => {
                    setInputText(e.target.value);
                    if (feedback?.type === 'error') {
                      setFeedback(null);
                    }
                  }}
                  onKeyDown={handleKeyDown}
                  placeholder="Write a note, reminder, or quick idea..."
                  className="w-full min-h-[120px] resize-y px-4 py-3.5 text-[15px] leading-relaxed text-[#111827] placeholder-[#6b7280] bg-[#f9fafb] border border-[#e4e7ec] rounded-[10px] outline-none transition-colors hover:border-[#cbd2dc] focus:bg-white focus:border-[#1d4ed8] focus:ring-3 focus:ring-[#1d4ed8]/15 disabled:opacity-65"
                />

                <div className="mt-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-[13px] text-[#6b7280]">
                    <span
                      className={`font-mono tabular-nums ${
                        trimmedLength > MAX_NOTE_LENGTH
                          ? 'text-[#b91c1c] font-medium'
                          : trimmedLength >= WARNING_THRESHOLD
                            ? 'text-[#b45309]'
                            : ''
                      }`}
                    >
                      {trimmedLength} / {MAX_NOTE_LENGTH}
                    </span>
                    <span className="hidden sm:inline text-[#cbd2dc]" aria-hidden="true">
                      ·
                    </span>
                    <span className="hidden sm:inline">Ctrl+Enter to save</span>
                  </div>

                  <button
                    type="submit"
                    disabled={isSaving}
                    className="min-w-[104px] min-h-[42px] px-5 py-2.5 text-sm font-semibold text-white bg-[#1d4ed8] rounded-[8px] transition-all hover:bg-[#1e40af] active:translate-y-[1px] focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-[#1d4ed8]/25 disabled:opacity-65 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {isSaving ? 'Saving...' : 'Save'}
                  </button>
                </div>
              </form>

              {feedback && (
                <div
                  role={feedback.type === 'success' ? 'status' : 'alert'}
                  aria-live="polite"
                  className={`mt-4 px-3.5 py-2.5 rounded-[8px] border text-sm flex items-start gap-2.5 ${
                    feedback.type === 'success'
                      ? 'bg-[#f0fdfa] border-[#99f6e4] text-[#0f766e]'
                      : 'bg-[#fef2f2] border-[#fecaca] text-[#b91c1c]'
                  }`}
                >
                  <span className="font-bold leading-snug" aria-hidden="true">
                    {feedback.type === 'success' ? '✓' : '!'}
                  </span>
                  <p className="flex-1 m-0">{feedback.message}</p>
                  <button
                    type="button"
                    onClick={() => setFeedback(null)}
                    aria-label="Dismiss message"
                    className="text-lg leading-none px-1 opacity-70 hover:opacity-100 cursor-pointer"
                  >
                    ×
                  </button>
                </div>
              )}
            </section>

            <section className="mt-9" aria-labelledby="preview-saved-heading">
              <div className="flex items-baseline justify-between gap-3 mb-4">
                <h2
                  id="preview-saved-heading"
                  className="text-[17px] font-semibold tracking-tight text-[#111827]"
                >
                  Saved Notes
                </h2>
                <div className="flex items-center gap-3 text-[13px] text-[#6b7280]">
                  <span>Newest first</span>
                  {notes.length > 0 && (
                    <>
                      <span className="text-[#cbd2dc]" aria-hidden="true">
                        ·
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setNotes([]);
                          showBanner('success', 'Preview notes cleared.');
                        }}
                        className="inline-flex items-center gap-1 text-[#6b7280] hover:text-[#b91c1c] transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Clear preview</span>
                      </button>
                    </>
                  )}
                </div>
              </div>

              {notes.length === 0 ? (
                <div className="bg-white border border-[#e4e7ec] rounded-[14px] px-6 py-10 text-center">
                  <FileText
                    className="w-9 h-9 text-[#6b7280] mx-auto mb-3 stroke-[1.5]"
                    aria-hidden="true"
                  />
                  <h3 className="text-base font-semibold text-[#111827]">No notes yet</h3>
                  <p className="mt-1.5 text-sm text-[#4b5563] max-w-[340px] mx-auto">
                    Write your first note above and click Save to store it here.
                  </p>
                </div>
              ) : (
                <ul className="space-y-3" aria-label="List of saved notes">
                  {notes.map((note) => (
                    <li
                      key={note.id}
                      className="bg-white border border-[#e4e7ec] rounded-[10px] px-5 py-4.5 shadow-[0_1px_2px_rgba(17,24,39,0.04)] transition-all hover:border-[#cbd2dc] hover:shadow-[0_6px_18px_rgba(17,24,39,0.06)] hover:-translate-y-[1px]"
                    >
                      <p className="text-[15px] leading-relaxed text-[#111827] whitespace-pre-wrap break-words">
                        {note.text}
                      </p>
                      <div className="mt-3.5 pt-3 border-t border-[#f0f2f5] flex items-center justify-between gap-3">
                        <time
                          dateTime={note.created_at}
                          className="font-mono text-xs text-[#6b7280] tabular-nums"
                        >
                          {formatReadableTimestamp(note.created_at)}
                        </time>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <p className="mt-10 pt-5 border-t border-[#e4e7ec] text-center text-[13px] text-[#6b7280]">
              Interactive UI preview uses browser storage here. The Flask + SQLite3 source code
              lives in <span className="font-mono text-[#4b5563]">quick-notes/</span> — open Project
              Files or Run &amp; Test to inspect and run it locally.
            </p>
          </div>
        )}

        {activeTab === 'files' && (
          <div className="max-w-5xl mx-auto px-5 py-10">
            <div className="mb-6">
              <h1 className="text-2xl font-bold tracking-tight text-[#111827]">
                Project Source Files
              </h1>
              <p className="mt-1 text-sm text-[#4b5563]">
                Pure HTML5, CSS3, Vanilla JavaScript, Python Flask, and SQLite3 — synced directly
                from the workspace files.
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)] gap-5 items-start">
              <aside className="bg-white border border-[#e4e7ec] rounded-[12px] overflow-hidden">
                <div className="px-4 py-3 border-b border-[#e4e7ec] text-xs font-semibold text-[#4b5563]">
                  quick-notes/
                </div>
                <ul className="divide-y divide-[#f0f2f5]">
                  {PROJECT_FILES.map((file) => {
                    const isActive = file.path === selectedFile.path;
                    const shortPath = file.path.replace(/^quick-notes\//, '');
                    return (
                      <li key={file.path}>
                        <button
                          type="button"
                          onClick={() => setSelectedPath(file.path)}
                          className={`w-full text-left px-4 py-3 flex items-center gap-2.5 text-sm transition-colors cursor-pointer ${
                            isActive
                              ? 'bg-[#eff6ff] text-[#1d4ed8] font-medium'
                              : 'text-[#374151] hover:bg-[#f9fafb]'
                          }`}
                        >
                          <FileCode2 className="w-4 h-4 shrink-0 opacity-75" aria-hidden="true" />
                          <span className="font-mono text-[13px] truncate">{shortPath}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </aside>

              <div className="bg-white border border-[#e4e7ec] rounded-[12px] overflow-hidden min-w-0">
                <div className="px-5 py-3.5 border-b border-[#e4e7ec] flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="font-mono text-sm font-medium text-[#111827] truncate">
                      {selectedFile.path}
                    </h2>
                    <p className="text-xs text-[#6b7280] mt-0.5">{selectedFile.summary}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyText(selectedFile.path, selectedFile.content)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#111827] bg-white border border-[#d1d5db] rounded-[8px] hover:bg-[#f9fafb] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {copiedId === selectedFile.path ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#0f766e]" aria-hidden="true" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Copy file</span>
                      </>
                    )}
                  </button>
                </div>
                <pre className="p-5 overflow-x-auto text-[12.5px] leading-relaxed font-mono text-[#1f2937] bg-[#f9fafb] max-h-[620px] m-0">
                  <code>{selectedFile.content}</code>
                </pre>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'guide' && (
          <div className="max-w-3xl mx-auto px-5 py-10 space-y-8">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-[#111827]">
                Run &amp; Test Locally
              </h1>
              <p className="mt-1.5 text-[15px] text-[#4b5563]">
                This workspace ships the complete Flask + SQLite3 application inside{' '}
                <span className="font-mono text-[#111827]">quick-notes/</span>. Because Flask and
                pip are not preinstalled in this browser preview container, run the commands below
                locally to start the Python server and execute{' '}
                <span className="font-mono text-[#111827]">check_notes.py</span>.
              </p>
            </div>

            <section className="bg-white border border-[#e4e7ec] rounded-[12px] p-6 space-y-5">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#111827]">
                <Terminal className="w-4 h-4 text-[#1d4ed8]" aria-hidden="true" />
                <h2>1. Install and start the Flask server</h2>
              </div>

              {[
                {
                  id: 'cmd-unix',
                  label: 'macOS / Linux',
                  cmd: 'cd quick-notes\npython3 -m venv .venv\nsource .venv/bin/activate\npip install -r requirements.txt\npython app.py',
                },
                {
                  id: 'cmd-win',
                  label: 'Windows (PowerShell)',
                  cmd: 'cd quick-notes\npython -m venv .venv\n.venv\\Scripts\\Activate.ps1\npip install -r requirements.txt\npython app.py',
                },
              ].map((block) => (
                <div key={block.id}>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-medium text-[#4b5563]">{block.label}</span>
                    <button
                      type="button"
                      onClick={() => copyText(block.id, block.cmd)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#1d4ed8] hover:text-[#1e40af] cursor-pointer"
                    >
                      {copiedId === block.id ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                  <pre className="p-4 rounded-[8px] bg-[#f9fafb] border border-[#e4e7ec] font-mono text-[13px] leading-relaxed text-[#111827] overflow-x-auto m-0">
                    <code>{block.cmd}</code>
                  </pre>
                </div>
              ))}
              <p className="text-sm text-[#4b5563] m-0">
                Open <span className="font-mono text-[#111827]">http://127.0.0.1:5000</span> in
                your browser. The <span className="font-mono text-[#111827]">notes.db</span> file
                is created automatically alongside <span className="font-mono">app.py</span>.
              </p>
            </section>

            <section className="bg-white border border-[#e4e7ec] rounded-[12px] p-6 space-y-4">
              <div className="flex items-center justify-between gap-4">
                <h2 className="text-sm font-semibold text-[#111827]">
                  2. Run the automated API verification suite
                </h2>
                <button
                  type="button"
                  onClick={() => copyText('cmd-test', 'python check_notes.py')}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#1d4ed8] hover:text-[#1e40af] cursor-pointer"
                >
                  {copiedId === 'cmd-test' ? 'Copied' : 'Copy'}
                </button>
              </div>
              <pre className="p-4 rounded-[8px] bg-[#f9fafb] border border-[#e4e7ec] font-mono text-[13px] text-[#111827] overflow-x-auto m-0">
                <code>python check_notes.py</code>
              </pre>
              <ul className="space-y-2 text-sm text-[#374151] list-disc pl-5 m-0">
                <li>Rejects empty and whitespace-only notes with HTTP 400.</li>
                <li>
                  Rejects invalid JSON, empty bodies, non-objects, missing{' '}
                  <span className="font-mono">text</span>, non-strings, and{' '}
                  <span className="font-mono">NaN</span> with HTTP 400.
                </li>
                <li>Rejects notes over 1,000 characters and accepts notes at exactly 1,000.</li>
                <li>Trims surrounding whitespace and returns HTTP 201 with id, text, created_at.</li>
                <li>Returns notes ordered newest first on GET /notes.</li>
                <li>Verifies persistence after terminating and restarting the Flask process.</li>
              </ul>
            </section>

            <section className="bg-white border border-[#e4e7ec] rounded-[12px] overflow-hidden">
              <div className="px-6 py-4 border-b border-[#e4e7ec]">
                <h2 className="text-sm font-semibold text-[#111827]">REST API Summary</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-[#e4e7ec] text-xs text-[#6b7280] bg-[#f9fafb]">
                      <th className="py-3 px-6 font-medium">Method</th>
                      <th className="py-3 px-6 font-medium">Endpoint</th>
                      <th className="py-3 px-6 font-medium">Success</th>
                      <th className="py-3 px-6 font-medium">Behavior</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#f0f2f5] text-[#374151]">
                    <tr>
                      <td className="py-3.5 px-6 font-mono text-xs font-medium text-[#111827]">
                        GET
                      </td>
                      <td className="py-3.5 px-6 font-mono text-xs">/notes</td>
                      <td className="py-3.5 px-6 font-mono text-xs tabular-nums">200</td>
                      <td className="py-3.5 px-6">
                        Returns all saved notes ordered newest first.
                      </td>
                    </tr>
                    <tr>
                      <td className="py-3.5 px-6 font-mono text-xs font-medium text-[#111827]">
                        POST
                      </td>
                      <td className="py-3.5 px-6 font-mono text-xs">/notes</td>
                      <td className="py-3.5 px-6 font-mono text-xs tabular-nums">201</td>
                      <td className="py-3.5 px-6">
                        Validates JSON payload, trims whitespace, persists to SQLite, returns saved
                        note.
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
