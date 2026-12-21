'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  ArrowDown,
  ArrowUp,
  Clock,
  Copy,
  GripVertical,
  Hammer,
  ImageIcon,
  Video,
  Paperclip,
  Settings,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/admin-ui/dropdown-menu';
import { Icon, type IconName } from '@/components/icons';
import { RichTextEditor } from './RichTextEditor';
import { ImportFileDialog } from './ImportFileDialog';
import type { ImportedBlock } from '@/lib/lesson-import';
import { addLessonFile, removeLessonFile } from '@/lib/actions/lesson-files';
import { lessonTypeIcon, lessonTypeLabel } from '@/components/learner/lesson-type';
import type { LessonDocument } from '@/lib/actions/curriculum';
import { cn } from '@/lib/cn';
import { deriveLessonType } from '@/lib/derive-lesson-type';
import { listRows } from '@/lib/list-items';
import { ThumbnailBanner } from './ThumbnailBanner';
import type { ContentBlockType, Lesson } from '@/lib/types';

type CanvasBlock = {
  key: string;
  type: ContentBlockType;
  content: string;
  items: string[];
  url: string;
};
export type CanvasDoc = Omit<LessonDocument, 'blocks'> & { blocks: CanvasBlock[] };

const newBlock = (type: ContentBlockType): CanvasBlock => ({
  key: crypto.randomUUID(),
  type,
  content: '',
  items: type === 'bullet-list' || type === 'numbered-list' ? [''] : [],
  url: '',
});

export function lessonToDoc(lesson: Lesson): CanvasDoc {
  return {
    title: lesson.title === 'Untitled lesson' ? '' : lesson.title,
    durationMinutes: lesson.durationMinutes,
    handsOnMinutes: lesson.handsOnMinutes,
    blocks: lesson.blocks.map((b) => ({
      key: b.id,
      type: b.type,
      content: b.content,
      items: b.items,
      url: b.url ?? '',
    })),
  };
}

const blockTypes: { type: ContentBlockType; label: string; icon: IconName }[] = [
  { type: 'text', label: 'Text', icon: 'file-text' },
  { type: 'header-1', label: 'Heading 1', icon: 'header' },
  { type: 'header-2', label: 'Heading 2', icon: 'header' },
  { type: 'header-3', label: 'Heading 3', icon: 'header' },
  { type: 'bullet-list', label: 'Bullet list', icon: 'list' },
  { type: 'numbered-list', label: 'Numbered list', icon: 'numbered-list' },
  { type: 'image', label: 'Image', icon: 'image' },
  { type: 'video', label: 'Video', icon: 'play' },
];

const gutterButton =
  'grid h-11 w-8 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground lg:h-7 lg:w-6';
const bare =
  'doc-field w-full border-0 bg-transparent p-0 text-foreground outline-none placeholder:text-muted-foreground/60';
const chip =
  'inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 text-xs text-muted-foreground focus-within:border-primary lg:min-h-8';

const railButton =
  'relative grid size-11 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground lg:size-9';

function MinutesInput({
  value,
  min,
  label,
  onChange,
}: {
  value: number;
  min: number;
  label: string;
  onChange: (n: number) => void;
}) {
  // Local text so the field can be empty mid-edit; only valid numbers reach the document.
  const [text, setText] = useState(String(value));
  return (
    <>
      <input
        type="number"
        min={min}
        aria-label={`${label} minutes`}
        className="w-12 bg-transparent text-right font-medium text-foreground outline-none"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          const n = Number(e.target.value);
          if (e.target.value !== '' && Number.isInteger(n) && n >= min) onChange(n);
        }}
        onBlur={() => setText(String(value))}
      />
      min
    </>
  );
}

/** Document-style lesson editor. Every change is handed to `onChange`, which autosaves.
 * docs/superpowers/specs/2026-12-16-course-editor-design.md, "Lesson canvas". */
export function LessonCanvas({
  lesson,
  courseSlug,
  initialDoc,
  onChange,
}: {
  lesson: Lesson;
  courseSlug: string;
  initialDoc: CanvasDoc;
  onChange: (doc: CanvasDoc, opts: { now: boolean }) => void;
}) {
  const [doc, setDoc] = useState<CanvasDoc>(() =>
    initialDoc.blocks.length > 0 ? initialDoc : { ...initialDoc, blocks: [newBlock('text')] },
  );
  const [importAt, setImportAt] = useState<number | null>(null);
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState(lesson.files);
  const [fileError, setFileError] = useState('');
  const [panel, setPanel] = useState<'settings' | 'files' | null>(null);

  async function attach(file: File) {
    setFileError('');
    const fd = new FormData();
    fd.set('file', file);
    const res = await addLessonFile(courseSlug, lesson.id, fd);
    if (!res.ok) return setFileError(res.error);
    setFiles((f) => [...f, res.file]);
    router.refresh();
  }
  async function detach(id: string) {
    setFileError('');
    const res = await removeLessonFile(courseSlug, id);
    if (!res.ok) return setFileError('Could not remove that file.');
    setFiles((f) => f.filter((x) => x.id !== id));
    router.refresh();
  }
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  function change(patch: Partial<CanvasDoc>, now = false) {
    const next = { ...doc, ...patch };
    setDoc(next);
    onChange(next, { now });
  }
  const setBlocks = (blocks: CanvasBlock[]) =>
    change({ blocks: blocks.length > 0 ? blocks : [newBlock('text')] }, true);
  const patchBlock = (key: string, patch: Partial<CanvasBlock>) =>
    change({ blocks: doc.blocks.map((b) => (b.key === key ? { ...b, ...patch } : b)) });

  function insertAfter(index: number, type: ContentBlockType) {
    const target = doc.blocks[index];
    const replace = target.type === 'text' && !target.content.trim();
    const next = doc.blocks.slice();
    next.splice(replace ? index : index + 1, replace ? 1 : 0, newBlock(type));
    setBlocks(next);
  }

  function insertImported(index: number, imported: ImportedBlock[]) {
    const target = doc.blocks[index];
    const replace = target?.type === 'text' && !target.content.trim();
    const fresh = imported.map((b) => ({ ...b, key: crypto.randomUUID(), url: '' }));
    const next = doc.blocks.slice();
    next.splice(replace ? index : index + 1, replace ? 1 : 0, ...fresh);
    setBlocks(next);
  }

  const type = deriveLessonType(lesson.type, doc.blocks);

  return (
    <div className="mx-auto w-full max-w-3xl pb-24">
      <div className="pl-16 lg:pl-12">
        <div className="mb-4">
          <ThumbnailBanner
            compact
            slug={courseSlug}
            thumbnail={lesson.thumbnail}
            lessonId={lesson.id}
          />
        </div>
        <input
          aria-label="Lesson title"
          className={cn(bare, 'text-2xl font-semibold')}
          placeholder="Untitled lesson"
          value={doc.title}
          autoFocus={!doc.title}
          onChange={(e) => change({ title: e.target.value })}
        />
      </div>

      <DndContext
        id="lesson-blocks"
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={({ active, over }) => {
          if (!over || active.id === over.id) return;
          const at = (id: unknown) => doc.blocks.findIndex((b) => b.key === id);
          setBlocks(arrayMove(doc.blocks, at(active.id), at(over.id)));
        }}
      >
        <SortableContext
          items={doc.blocks.map((b) => b.key)}
          strategy={verticalListSortingStrategy}
        >
          <div className="mt-6 flex flex-col gap-2">
            {doc.blocks.map((block, i) => (
              <BlockRow
                key={block.key}
                block={block}
                first={i === 0}
                last={i === doc.blocks.length - 1}
                onPatch={(patch) => patchBlock(block.key, patch)}
                onInsert={(t) => insertAfter(i, t)}
                onImport={() => setImportAt(i)}
                onMove={(by) => setBlocks(arrayMove(doc.blocks, i, i + by))}
                onDuplicate={() =>
                  setBlocks([
                    ...doc.blocks.slice(0, i + 1),
                    { ...block, key: crypto.randomUUID() },
                    ...doc.blocks.slice(i + 1),
                  ])
                }
                onDelete={() => setBlocks(doc.blocks.filter((b) => b.key !== block.key))}
              />
            ))}
          </div>
        </SortableContext>
      </DndContext>
      <aside className="fixed bottom-0 right-0 top-12 z-30 flex w-12 flex-col items-center gap-1 border-l bg-background py-2">
        {(
          [
            ['settings', 'Lesson settings', <Settings key="s" className="size-4" />],
            ['files', 'Downloads', <Paperclip key="f" className="size-4" />],
          ] as const
        ).map(([id, label, icon]) => (
          <button
            key={id}
            type="button"
            aria-label={label}
            title={label}
            aria-pressed={panel === id}
            className={cn(railButton, panel === id && 'bg-muted text-foreground')}
            onClick={() => setPanel(panel === id ? null : id)}
          >
            {icon}
            {id === 'files' && files.length > 0 && (
              <span className="absolute -right-0.5 -top-0.5 grid size-4 place-items-center rounded-full bg-primary text-[10px] text-primary-foreground">
                {files.length}
              </span>
            )}
          </button>
        ))}
        <button
          type="button"
          aria-label="Import text from file"
          title="Import text from file"
          className={railButton}
          onClick={() => setImportAt(doc.blocks.length - 1)}
        >
          <Icon name="upload" className="size-4" />
        </button>
      </aside>
      {panel && (
        <section
          aria-label={panel === 'settings' ? 'Lesson settings' : 'Downloads'}
          className="fixed bottom-0 right-12 top-12 z-30 w-72 max-w-[calc(100vw-3rem)] overflow-y-auto border-l bg-background p-4 shadow-lg"
          onKeyDown={(e) => e.key === 'Escape' && setPanel(null)}
        >
          <button
            type="button"
            aria-label="Close panel"
            className="absolute right-2 top-2 grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
            onClick={() => setPanel(null)}
          >
            <X className="size-4" />
          </button>
          {panel === 'settings' ? (
            <div className="flex flex-col gap-4 text-sm">
              <h2 className="font-semibold">Lesson settings</h2>
              <div className="flex items-center gap-2 text-muted-foreground">
                <Icon name={lessonTypeIcon[type]} className="size-4" />
                {lessonTypeLabel[type]} lesson
              </div>
              <label className={chip}>
                <Clock className="size-3.5" />
                Classroom
                <MinutesInput
                  label="Classroom"
                  min={1}
                  value={doc.durationMinutes}
                  onChange={(n) => change({ durationMinutes: n })}
                />
              </label>
              {doc.handsOnMinutes > 0 ? (
                <span className={chip}>
                  <Hammer className="size-3.5" />
                  Hands-on
                  <MinutesInput
                    label="Hands-on"
                    min={1}
                    value={doc.handsOnMinutes}
                    onChange={(n) => change({ handsOnMinutes: n })}
                  />
                  <button
                    type="button"
                    aria-label="Remove hands-on time"
                    className="-mr-2 grid size-9 place-items-center rounded-full hover:bg-muted lg:size-6"
                    onClick={() => change({ handsOnMinutes: 0 }, true)}
                  >
                    <X className="size-3.5" />
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  className={cn(chip, 'hover:bg-muted')}
                  onClick={() => change({ handsOnMinutes: 30 }, true)}
                >
                  <Plus className="size-3.5" />
                  Add hands-on time
                </button>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-3 text-sm">
              <h2 className="font-semibold">Downloads</h2>
              {files.length === 0 && <p className="text-muted-foreground">No files attached.</p>}
              {files.map((f) => (
                <span key={f.id} className={chip}>
                  <Icon name="file-text" className="size-3.5" />
                  <span className="min-w-0 flex-1 truncate" title={f.name}>
                    {f.name}
                  </span>
                  <button
                    type="button"
                    aria-label={`Remove ${f.name}`}
                    className="-mr-2 grid size-9 place-items-center rounded-full hover:bg-muted lg:size-6"
                    onClick={() => detach(f.id)}
                  >
                    <X className="size-3.5" />
                  </button>
                </span>
              ))}
              <button
                type="button"
                className={cn(chip, 'hover:bg-muted')}
                onClick={() => fileInput.current?.click()}
              >
                <Plus className="size-3.5" />
                Add download
              </button>
              {fileError && (
                <p role="alert" className="text-destructive">
                  {fileError}
                </p>
              )}
            </div>
          )}
        </section>
      )}
      <input
        ref={fileInput}
        type="file"
        hidden
        aria-label="File to attach"
        accept=".pdf,.docx,.png,.jpg,.jpeg"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void attach(file);
        }}
      />
      <ImportFileDialog
        open={importAt !== null}
        onOpenChange={(o) => !o && setImportAt(null)}
        onImported={(blocks, file, withFile) => {
          if (importAt !== null) insertImported(importAt, blocks);
          if (withFile) void attach(file);
        }}
      />
    </div>
  );
}

function BlockRow({
  block,
  first,
  last,
  onPatch,
  onInsert,
  onImport,
  onMove,
  onDuplicate,
  onDelete,
}: {
  block: CanvasBlock;
  first: boolean;
  last: boolean;
  onPatch: (patch: Partial<CanvasBlock>) => void;
  onInsert: (type: ContentBlockType) => void;
  onImport: () => void;
  onMove: (by: -1 | 1) => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: block.key,
  });

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn('group flex items-start', isDragging && 'relative z-10 opacity-70')}
    >
      <div
        className={cn(
          'flex w-16 shrink-0 justify-start lg:w-12 lg:justify-center',
          '[@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-focus-within:opacity-100 [@media(hover:hover)]:group-hover:opacity-100',
          menuOpen && '[@media(hover:hover)]:opacity-100',
        )}
      >
        <DropdownMenu>
          <DropdownMenuTrigger className={gutterButton} aria-label="Add block below">
            <Plus className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {blockTypes.map((t) => (
              <DropdownMenuItem key={t.type} onSelect={() => onInsert(t.type)}>
                <Icon name={t.icon} className="size-4" />
                {t.label}
              </DropdownMenuItem>
            ))}
            <DropdownMenuItem onSelect={onImport}>
              <Icon name="upload" className="size-4" />
              Import text from file
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
          <DropdownMenuTrigger
            {...attributes}
            {...listeners}
            className={cn(gutterButton, 'cursor-grab touch-none')}
            aria-label="Drag to reorder, or open block options"
            // Radix opens on pointerdown, which would swallow the drag: open on click instead.
            onPointerDown={(e) => {
              listeners?.onPointerDown?.(e);
              e.preventDefault();
            }}
            onClick={() => setMenuOpen(true)}
          >
            <GripVertical className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuItem onSelect={onDuplicate}>
              <Copy className="size-4" />
              Duplicate
            </DropdownMenuItem>
            <DropdownMenuItem disabled={first} onSelect={() => onMove(-1)}>
              <ArrowUp className="size-4" />
              Move up
            </DropdownMenuItem>
            <DropdownMenuItem disabled={last} onSelect={() => onMove(1)}>
              <ArrowDown className="size-4" />
              Move down
            </DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onSelect={onDelete}>
              <Trash2 className="size-4" />
              Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div className="min-w-0 flex-1 py-2.5 lg:py-0.5">
        <BlockBody block={block} onPatch={onPatch} onDelete={onDelete} />
      </div>
    </div>
  );
}

const textStyles: Partial<Record<ContentBlockType, { className: string; placeholder: string }>> = {
  text: { className: 'text-base leading-relaxed', placeholder: 'Write something here…' },
  'header-1': { className: 'text-xl font-semibold', placeholder: 'Heading 1' },
  'header-2': { className: 'text-lg font-semibold', placeholder: 'Heading 2' },
  'header-3': { className: 'text-base font-semibold', placeholder: 'Heading 3' },
};

function BlockBody({
  block,
  onPatch,
  onDelete,
}: {
  block: CanvasBlock;
  onPatch: (patch: Partial<CanvasBlock>) => void;
  onDelete: () => void;
}) {
  if (block.type === 'text') {
    return <RichTextEditor content={block.content} onChange={(content) => onPatch({ content })} />;
  }

  const text = textStyles[block.type];
  if (text) {
    return (
      <textarea
        aria-label={text.placeholder}
        rows={1}
        className={cn(bare, 'field-sizing-content block resize-none', text.className)}
        placeholder={text.placeholder}
        value={block.content}
        onChange={(e) => onPatch({ content: e.target.value })}
      />
    );
  }

  if (block.type === 'image' || block.type === 'video') {
    const kind = block.type === 'image' ? 'Image' : 'Video';
    return (
      <div
        className={cn(
          'relative flex flex-col gap-2',
          !block.url && 'rounded-xl border-2 border-dashed bg-muted/40 p-6',
        )}
      >
        <button
          type="button"
          aria-label={`Delete ${kind.toLowerCase()} block`}
          title="Delete"
          className="absolute top-2 right-2 z-10 grid size-9 place-items-center rounded-full bg-background/90 text-muted-foreground shadow-sm hover:text-destructive lg:size-7"
          onClick={onDelete}
        >
          <Trash2 className="size-4" />
        </button>
        {block.url &&
          (block.type === 'image' ? (
            // eslint-disable-next-line @next/next/no-img-element -- admin-supplied external URL
            <img
              src={block.url}
              alt=""
              className="max-h-96 w-full rounded-xl border object-cover"
            />
          ) : (
            <video controls src={block.url} className="max-h-96 w-full rounded-xl border" />
          ))}
        {!block.url && (
          <div className="flex flex-col items-center gap-1 pt-2 text-muted-foreground">
            {block.type === 'image' ? (
              <ImageIcon className="size-8" aria-hidden />
            ) : (
              <Video className="size-8" aria-hidden />
            )}
            <p className="text-sm font-medium text-foreground">
              Add {kind === 'Image' ? 'an image' : 'a video'}
            </p>
            <p className="text-xs">Paste a link below. Learners will see it here.</p>
          </div>
        )}
        <input
          type="url"
          aria-label={`${kind} URL`}
          className="min-h-10 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus:border-primary"
          placeholder={`Paste ${kind === 'Image' ? 'an image' : 'a video'} link, e.g. https://…`}
          value={block.url}
          onChange={(e) => onPatch({ url: e.target.value })}
        />
        <input
          aria-label={`${kind} caption`}
          className={cn(bare, 'text-xs')}
          placeholder="Caption (optional)"
          value={block.content}
          onChange={(e) => onPatch({ content: e.target.value })}
        />
      </div>
    );
  }

  const items = block.items.length > 0 ? block.items : [''];
  const set = (next: string[]) => onPatch({ items: next });
  const rows = listRows(items, block.type === 'numbered-list');
  const depthOf = (i: number) => rows[i].depth;
  // Word-style: Tab nests under the item above (one level deeper at most), Shift+Tab lifts it back out.
  const reindent = (i: number, d: number) =>
    set(items.map((v, j) => (j === i ? '\t'.repeat(d) + rows[i].text : v)));
  return (
    <div className="flex flex-col gap-1">
      {rows.map((row, i) => (
        <div
          key={i}
          className="group/item flex items-center gap-2"
          style={{ paddingLeft: row.depth * 24 }}
        >
          <span
            className="w-6 shrink-0 text-right tabular-nums text-base leading-relaxed text-muted-foreground"
            aria-hidden
          >
            {row.marker}
          </span>
          <input
            aria-label={`Item ${i + 1}`}
            className={cn(bare, 'text-base leading-relaxed')}
            placeholder="List item"
            value={row.text}
            onChange={(e) =>
              set(items.map((v, j) => (j === i ? '\t'.repeat(row.depth) + e.target.value : v)))
            }
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === 'Tab') {
                const d = e.shiftKey ? row.depth - 1 : row.depth + 1;
                if (d < 0 || (i === 0 && d > 0) || (i > 0 && d > depthOf(i - 1) + 1)) return;
                e.preventDefault();
                reindent(i, d);
                return;
              }
              if (e.key !== 'Enter') return;
              e.preventDefault();
              set([...items.slice(0, i + 1), '\t'.repeat(row.depth), ...items.slice(i + 1)]);
              const el = e.currentTarget.parentElement;
              requestAnimationFrame(() => el?.nextElementSibling?.querySelector('input')?.focus());
            }}
          />
          {items.length > 1 && (
            <button
              type="button"
              aria-label={`Remove item ${i + 1}`}
              className={cn(
                gutterButton,
                '[@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-focus-within/item:opacity-100 [@media(hover:hover)]:group-hover/item:opacity-100',
              )}
              onClick={() => set(items.filter((_, j) => j !== i))}
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>
      ))}
      <button
        type="button"
        className="ml-8 flex min-h-9 items-center gap-1.5 self-start text-xs text-muted-foreground hover:text-foreground"
        onClick={() => set([...items, ''])}
      >
        <Plus className="size-3.5" />
        Add item
      </button>
    </div>
  );
}
