# Lesson import from Word/PDF + attached files — design

Status: draft, awaiting approval. Branch `feature/lesson-import-from-file`.

## Why
Admins already have lesson material in Word/PDF. Retyping it into the editor is slow. Two needs:
1. Pull the **text** of a file into a lesson as normal editable content.
2. Let learners **download the original file** from the lesson.

## Goals
- "Import from file" in the `+` block menu. `.docx` and `.pdf`, max 10 MB. Only adds, never replaces.
- Word keeps headings, paragraphs, bold/italic, bullet and numbered lists. PDF gives plain paragraphs.
- A scanned PDF (no text) shows "No text found to import."
- A new per-lesson **Files** list: admin attaches/removes files, learner downloads them.

## Non-goals
Images, tables, old `.doc`, OCR, file reordering, per-file permissions, replacing existing blocks.

## Approach
**Import is server-side, one action.** `importLessonFile(formData)` checks admin + magic bytes
(`PK` zip header + `word/` for docx, `%PDF` for pdf) + 10 MB, extracts text, and returns a
Tiptap JSON string. Nothing is stored for import alone.
- docx: `mammoth` → HTML → blocks, via a small tokenizer in `src/lib/lesson-import.ts` (mammoth output
  is simple machine-made HTML; no HTML-parser dependency exists and none is added).
- pdf: `unpdf` → text → one text block per blank-line-separated paragraph.
- **Changed after reading the code:** the editor has lists switched off inside text blocks and
  `rich-text.tsx` renders no lists, so lists cannot live in a rich-text block. The import produces the
  editor's existing block types: `header-1..3` (plain text), `text` (Tiptap JSON only when it has
  bold/italic, else plain), `bullet-list`/`numbered-list` (`items[]`, plain text, so bold inside a list
  item is lost). Blocks are inserted at the clicked spot, same replace-if-empty rule as `insertAfter`.
- The import dialog has a checkbox "Also attach the original file" (on by default). It calls the
  Files upload below.

**Files are separate from the autosave.** `saveLesson` deletes and recreates blocks, so files must
not live there. New table `LessonFile` (id, lessonId → Lesson cascade, name, path, size, mimeType,
order, createdAt), own actions `addLessonFile` / `removeLessonFile`, acting immediately.
- Storage: new private bucket `lesson-files`, copying `evidence-storage.ts` (admin client,
  lazy bucket create, magic-byte check, size cap). Allowed: PDF, docx, plus png/jpg. 10 MB.
- Download: a server action returns a short-lived signed URL, after checking the learner can
  access the lesson's course (same rule the lesson page uses — restricted/unlock gate included,
  see CLAUDE.local.md #9). Never a public URL.
- Deleting a lesson/course cascades rows; storage objects are removed in `removeLessonFile` only
  (orphans on cascade are an accepted shortcut, noted in code).

## Where the Files UI sits (the open question)
The canvas has no right panel. **Proposal:** a "Files" row directly under the title chips, using
the existing chip style: one chip per attached file (name, size, ✕ to remove) and an
"Attach file" dashed chip. Mobile-safe, no new layout. Learner side: a "Files" list under the
lesson content in `LessonPlayerView`, each a download link.

## Constraints
- Migration touches the shared dev DB: I ask before applying; `prisma migrate status` before merge.
- New deps: `mammoth`, `unpdf`.
- Tests only on the Docker test DB (`npm test`), never Supabase.

## Left to the builder
Exact chip wording, dialog copy, file-icon choice.

## Risks
- PDF text order/line breaks can be messy (multi-column PDFs). Accepted; admin edits after import.
- Word files with odd styles may lose formatting. Accepted.
