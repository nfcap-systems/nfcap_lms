# Lesson import + attached files — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** Import Word/PDF text into a lesson as editable blocks, and let admins attach files that learners download.

**Architecture:** Import is a stateless server action returning blocks; the client inserts them through the existing `setBlocks` path. Files are a separate `LessonFile` table + private bucket with their own immediate actions (not part of `saveLesson`).

**Tech Stack:** Next 16, Prisma 7, Supabase Storage, Vitest (Docker test DB only), `mammoth`, `unpdf`.

**Spec:** `docs/superpowers/specs/2026-12-17-lesson-import-and-files-design.md`

## Global Constraints
- Max 10 MB per file. Import accepts `.docx` and `.pdf` only; attach accepts PDF, docx, png, jpg.
- Check real magic bytes, not the declared type. Admin only (`requireAdmin`) for import/add/remove.
- Never run tests against Supabase; `npm test` uses Docker `nfcap-lms-test-db` (port 55432).
- Ask the user before applying the migration to the shared dev DB. Run `prisma migrate status` and report it before any merge. No push/PR until told. Stage explicit paths.
- Expected failures return `{ ok:false, error }`, not throw (CLAUDE.md error convention).

## Review Focus
- Scanned/empty PDF → "No text found to import." (Task 2 test)
- docx text with `<` or `&` must stay literal text (Task 1 test)
- Renamed file (e.g. a non-PDF named `.pdf`) rejected (Task 2 test)
- Learner without access to a restricted course must not get a download URL (Task 5 test)
- Import clicked on an empty text block replaces it, leaving no gap (Task 3, browser check in Task 7)

---

### Task 1: HTML/text → blocks converter
**Files:** Create `src/lib/lesson-import.ts`, `tests/unit/lesson-import.test.ts`. Run `npm i mammoth unpdf`.
**Produces:** `type ImportedBlock = { type: 'text'|'header-1'|'header-2'|'header-3'|'bullet-list'|'numbered-list'; content: string; items: string[] }`; `htmlToBlocks(html: string): ImportedBlock[]`; `textToBlocks(text: string): ImportedBlock[]`.

- [ ] Write tests: `<h1>`/`<h2>` → header blocks (h4–h6 → header-3); `<p>Hi <strong>there</strong></p>` → text block whose `content` is Tiptap JSON (`parseRichText` non-null, bold mark); plain `<p>` → plain string content; `<ul><li>a</li><li>b</li></ul>` → bullet-list `items ['a','b']`; `<ol>` → numbered-list; `<p>a &lt; b &amp; c</p>` → `content 'a < b & c'`; empty `<p></p>` skipped; `textToBlocks('one\n\ntwo\nlines')` → 2 text blocks, second `'two lines'`; `textToBlocks('  ')` → `[]`.
- [ ] Run `npx vitest run tests/unit/lesson-import.test.ts` → FAIL.
- [ ] Implement with a regex tokenizer over block-level tags; inline `<strong|b>`, `<em|i>` → Tiptap bold/italic marks, other tags stripped, entities decoded (`&amp; &lt; &gt; &quot; &#39; &nbsp;`).
- [ ] Run → PASS. Commit `lesson import: html/text to blocks converter`.

### Task 2: `importLessonFile` server action
**Files:** Create `src/lib/actions/lesson-import.ts`, `tests/unit/lesson-import-action.test.ts`.
**Consumes:** Task 1. **Produces:** `importLessonFile(formData: FormData): Promise<{ ok:true; blocks: ImportedBlock[] } | { ok:false; error: string }>` (form field `file`).

- [ ] Tests (mock admin as in `duplicate-lesson.test.ts`; non-admin throws): non-PDF bytes named `x.pdf` → ok:false; file over 10 MB → ok:false "too large"; `.txt` → ok:false "Word (.docx) or PDF"; a real tiny PDF with no text (bytes inline) → ok:false "No text found to import." Real docx extraction is verified in the browser (Task 7), not unit-tested.
- [ ] Run → FAIL.
- [ ] Implement: `requireAdmin`; type by magic bytes (`%PDF` / `PK\x03\x04`); docx via `mammoth.convertToHtml({buffer})` + `htmlToBlocks`; pdf via `unpdf` `extractText` (merged pages) + `textToBlocks`; zero blocks → "No text found to import."; library errors → "Could not read this file."
- [ ] Run → PASS. Commit.

### Task 3: "Import from file" in the editor
**Files:** Modify `src/components/admin/course-editor/LessonCanvas.tsx`; create `src/components/admin/course-editor/ImportFileDialog.tsx`.
**Produces:** `<ImportFileDialog open onOpenChange onImported(blocks: ImportedBlock[], file: File | null)>`; `BlockRow` prop `onImport: () => void`.

- [ ] Add menu item "Import from file" after the `blockTypes` items in the `+` menu; it opens the dialog (state in `LessonCanvas`, remembering the block index).
- [ ] Dialog: file input (`accept=".docx,.pdf"`), error text, busy state. The "Also attach the original file" checkbox is added in Task 6.
- [ ] In `LessonCanvas` add `insertBlocksAfter(index, imported)` using the same replace-if-empty rule as `insertAfter`, new `key` per block, then `setBlocks`.
- [ ] `npx tsc --noEmit` and `npm run lint` pass. Commit.

### Task 4: LessonFile table + storage
**Files:** Modify `prisma/schema.prisma`; create `prisma/migrations/20261217100000_add_lesson_file/`; create `src/lib/supabase/lesson-storage.ts`.
**Produces:** model `LessonFile { id, lessonId → Lesson (onDelete Cascade), name, path, size Int, mimeType, order Int, createdAt }` + `Lesson.files LessonFile[]`; `uploadLessonFile(path: string, file: File)`, `deleteLessonFile(path)`, `getLessonFileSignedUrl(path)` — copy `evidence-storage.ts`; bucket `lesson-files`; PDF/docx/png/jpg by magic bytes; 10 MB; no image downscale.

- [ ] Edit schema, write migration SQL with `prisma migrate diff`, `npx prisma generate`. **Stop and ask the user before applying to the dev DB**; then `prisma migrate deploy` + `migrate status`. Restart the dev server afterwards.
- [ ] Write the storage module. Commit.

### Task 5: add / remove / download actions
**Files:** Create `src/lib/actions/lesson-files.ts`; test `tests/unit/lesson-files.test.ts` (storage module mocked).
**Produces:** `type LessonFileInfo = { id: string; name: string; size: number }`; `addLessonFile(courseSlug: string, lessonId: string, formData: FormData): Promise<{ok:true; file: LessonFileInfo}|{ok:false; error:string}>`; `removeLessonFile(courseSlug: string, fileId: string): Promise<{ok:boolean}>`; `getLessonFileUrl(fileId: string): Promise<string>`.

- [ ] Tests: admin add creates a row with next `order` and calls upload; non-admin add throws; remove deletes the row and calls storage delete; `getLessonFileUrl` for a learner without access to a RESTRICTED course (no `CourseUnlock`) throws; with an unlock returns the mocked URL; admin always allowed.
- [ ] Run → FAIL. Implement; reuse the access rule the lesson page uses (find it from `CourseOverviewView`'s restricted/unlocked check — don't re-derive). Call `revalidateCourse` after add/remove.
- [ ] Run → PASS. Commit.

### Task 6: Files in data layer, admin chips, learner list
**Files:** Modify `src/lib/types.ts` (`Lesson.files: LessonFileInfo[]`), `src/lib/data/courses.ts` (select files by `order`), `LessonCanvas.tsx` (Files chip row under the title chips: chip per file with ✕, dashed "Attach file" chip → hidden input → `addLessonFile`), `ImportFileDialog.tsx` (checkbox "Also attach the original file", default on, calls `addLessonFile`), `src/components/learner/LessonPlayerView.tsx` ("Files" list under content; click → `getLessonFileUrl` → `window.open`).

- [ ] Fix every `Lesson` object that now lacks `files` (`tsc` lists them, including fixtures). `npx tsc --noEmit`, `npm run lint`, `npm test` pass. Commit.

### Task 7: Browser verification (real clicks, in `zz-editor-test-course`)
- [ ] Import a real .docx (heading, bold, bullets, numbered list), a text PDF, and a blank/scanned PDF: check blocks, friendly error, replace-if-empty, and that it persists after reload.
- [ ] Attach/remove a file as admin; as a learner with access, download from the player; confirm a learner without access can't. If demo logins fail (password drift), ask before resetting anything.
- [ ] Run `prisma migrate status` and report. List what wasn't checked. Do not push.
