'use client';

import { useRef, useState } from 'react';
import { Button } from '@/components/admin-ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/admin-ui/dialog';
import { importLessonFile } from '@/lib/actions/lesson-import';
import type { ImportedBlock } from '@/lib/lesson-import';

/** Pick a .docx/.pdf, get its text back as blocks. Nothing is saved until the editor autosaves. */
export function ImportFileDialog({
  open,
  onOpenChange,
  onImported,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported: (blocks: ImportedBlock[], file: File, attach: boolean) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pick = useRef<HTMLInputElement>(null);
  const [attach, setAttach] = useState(true);

  function close(next: boolean) {
    if (busy) return;
    if (!next) {
      setFile(null);
      setError('');
    }
    onOpenChange(next);
  }

  async function run() {
    if (!file) return;
    setBusy(true);
    setError('');
    const fd = new FormData();
    fd.set('file', file);
    const res = await importLessonFile(fd);
    setBusy(false);
    if (!res.ok) return setError(res.error);
    onImported(res.blocks, file, attach);
    close(false);
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Import text from a file</DialogTitle>
          <DialogDescription>
            Copies the text from a Word or PDF file into this lesson.
          </DialogDescription>
        </DialogHeader>
        <input
          ref={pick}
          type="file"
          hidden
          aria-label="File to import"
          accept=".docx,.pdf"
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            setError('');
          }}
        />
        <div className="flex items-center gap-3">
          <Button variant="outline" onClick={() => pick.current?.click()} disabled={busy}>
            Choose file
          </Button>
          <span className="truncate text-sm text-muted-foreground">
            {file ? file.name : 'Word (.docx) or PDF, up to 10 MB'}
          </span>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={attach} onChange={(e) => setAttach(e.target.checked)} />
          Also let learners download the file
        </label>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => close(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={run} disabled={!file || busy}>
            {busy ? 'Importing…' : 'Import'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
