'use client';

import { useState } from 'react';
import { getLessonFileUrl, type LessonFileInfo } from '@/lib/actions/lesson-files';

const kb = (n: number) =>
  n >= 1024 * 1024
    ? `${(n / 1024 / 1024).toFixed(1)} MB`
    : `${Math.max(1, Math.round(n / 1024))} KB`;

/** Files an admin attached to the lesson. Each click asks the server for a short-lived link. */
export function LessonFilesList({ files }: { files: LessonFileInfo[] }) {
  const [error, setError] = useState('');
  if (files.length === 0) return null;

  async function open(id: string) {
    setError('');
    try {
      window.open(await getLessonFileUrl(id), '_blank', 'noopener,noreferrer');
    } catch {
      setError('Could not open that file. Try again.');
    }
  }

  return (
    <section className="mt-8 border-t pt-4" aria-label="Files">
      <h2 className="text-sm font-semibold">Files</h2>
      <ul className="mt-2 flex flex-col gap-1.5">
        {files.map((f) => (
          <li key={f.id}>
            <button
              type="button"
              className="text-sm underline underline-offset-2"
              onClick={() => open(f.id)}
            >
              {f.name}
            </button>
            <span className="ml-2 text-xs text-[var(--ink-muted)]">{kb(f.size)}</span>
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      )}
    </section>
  );
}

/** Same files, shown in the lesson player's side-panel "File" tab: searchable rows with a download button. */
export function LessonFilesPanel({ files }: { files: LessonFileInfo[] }) {
  const [q, setQ] = useState('');
  const [error, setError] = useState('');
  if (files.length === 0) return <p className="lp-empty">No downloadable files for this lesson.</p>;
  const shown = files.filter((f) => f.name.toLowerCase().includes(q.trim().toLowerCase()));

  async function open(id: string) {
    setError('');
    try {
      window.open(await getLessonFileUrl(id), '_blank', 'noopener,noreferrer');
    } catch {
      setError('Could not open that file. Try again.');
    }
  }

  return (
    <div className="lp-list">
      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search files…"
        aria-label="Search files"
        className="mb-3 w-full rounded-lg border px-3 py-2 text-sm"
      />
      <ul className="flex flex-col gap-2">
        {shown.map((f) => (
          <li key={f.id} className="flex items-center gap-3 rounded-lg border p-3">
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold" title={f.name}>{f.name}</div>
              <div className="text-xs text-[var(--ink-muted)]">{kb(f.size)}</div>
            </div>
            <button
              type="button"
              className="text-sm font-semibold underline underline-offset-2"
              aria-label={`Download ${f.name}`}
              onClick={() => open(f.id)}
            >
              Download
            </button>
          </li>
        ))}
        {shown.length === 0 && <li className="lp-empty">No files match “{q}”.</li>}
      </ul>
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    </div>
  );
}
