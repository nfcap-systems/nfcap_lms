'use client';

import { useState } from 'react';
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
          <DialogTitle>Import from file</DialogTitle>
          <DialogDescription>
            Adds the text of a Word (.docx) or PDF file to this lesson, up to 10 MB. Images and
            tables are not imported. Your existing content stays as it is.
          </DialogDescription>
        </DialogHeader>
        <input
          type="file"
          aria-label="File to import"
          accept=".docx,.pdf"
          className="text-sm"
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            setError('');
          }}
        />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={attach} onChange={(e) => setAttach(e.target.checked)} />
          Also attach the original file for learners to download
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
