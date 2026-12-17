'use client';

import { useEffect, useState } from 'react';
import {
  EditorContent,
  useEditor,
  useEditorState,
  type Editor,
  type JSONContent,
} from '@tiptap/react';
import { BubbleMenu } from '@tiptap/react/menus';
import StarterKit from '@tiptap/starter-kit';
import { Color, TextStyle } from '@tiptap/extension-text-style';
import { Highlight } from '@tiptap/extension-highlight';
import { cn } from '@/lib/cn';
import {
  HIGHLIGHT_COLORS,
  TEXT_COLORS,
  isSafeHref,
  parseRichText,
  type RichNode,
} from '@/lib/rich-text';

function toDoc(content: string): JSONContent {
  return (
    (parseRichText(content) as JSONContent | null) ?? {
      type: 'doc',
      content: content.split('\n').map((line) => ({
        type: 'paragraph',
        content: line ? [{ type: 'text', text: line }] : [],
      })),
    }
  );
}

/** Unformatted text is stored as plain text, so only blocks that need JSON get it. */
function serialize(editor: Editor): string {
  if (editor.isEmpty) return '';
  const doc = editor.getJSON() as RichNode;
  const plain = doc.content?.every(
    (n) =>
      n.type === 'paragraph' &&
      (n.content ?? []).every((c) => c.type === 'text' && !c.marks?.length),
  );
  return plain ? editor.getText({ blockSeparator: '\n' }) : JSON.stringify(doc);
}

const item =
  'flex min-h-9 min-w-9 items-center justify-center rounded-md px-2 text-sm hover:bg-muted aria-pressed:bg-muted';

/** A text block with a toolbar that appears on selection. */
export function RichTextEditor({
  content,
  onChange,
}: {
  content: string;
  onChange: (content: string) => void;
}) {
  const [panel, setPanel] = useState<'text' | 'color' | 'link' | null>(null);
  const [href, setHref] = useState('');
  const editor = useEditor({
    immediatelyRender: false,
    content: toDoc(content),
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        blockquote: false,
        bulletList: false,
        orderedList: false,
        listItem: false,
        listKeymap: false,
        code: false,
        codeBlock: false,
        horizontalRule: false,
        trailingNode: false,
        link: { openOnClick: false, isAllowedUri: (url) => isSafeHref(url) },
      }),
      TextStyle,
      Color,
      Highlight.configure({ multicolor: true }),
    ],
    editorProps: {
      attributes: {
        role: 'textbox',
        'aria-label': 'Write something here…',
        'aria-multiline': 'true',
        class:
          'doc-field min-h-[1lh] text-base leading-relaxed text-foreground [&_h1]:text-xl [&_h1]:font-semibold [&_h2]:text-lg [&_h2]:font-semibold [&_h3]:text-base [&_h3]:font-semibold [&_a]:underline [&_p+p]:mt-2',
      },
    },
    onUpdate: ({ editor }) => onChange(serialize(editor)),
    onSelectionUpdate: () => setPanel(null),
  });
  const state = useEditorState({
    editor,
    selector: ({ editor }) =>
      editor && {
        empty: editor.isEmpty,
        bold: editor.isActive('bold'),
        italic: editor.isActive('italic'),
        underline: editor.isActive('underline'),
        strike: editor.isActive('strike'),
        link: editor.isActive('link'),
      },
  });
  // Any click outside the toolbar and its open panel closes the panel.
  useEffect(() => {
    if (!panel) return;
    const close = (e: PointerEvent) => {
      if (!(e.target as Element).closest('[role="toolbar"],[data-rte-panel]')) setPanel(null);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [panel]);
  if (!editor) return <div className="min-h-[1lh]" />;

  const run = () => editor.chain().focus();
  const toggle = (name: typeof panel) => setPanel(panel === name ? null : name);
  const marks = [
    { name: 'bold', label: 'Bold', glyph: <b>B</b>, on: () => run().toggleBold().run() },
    { name: 'italic', label: 'Italic', glyph: <i>I</i>, on: () => run().toggleItalic().run() },
    {
      name: 'underline',
      label: 'Underline',
      glyph: <u>U</u>,
      on: () => run().toggleUnderline().run(),
    },
    {
      name: 'strike',
      label: 'Strikethrough',
      glyph: <s>S</s>,
      on: () => run().toggleStrike().run(),
    },
  ] as const;

  function applyLink() {
    const value = href.trim();
    if (!value) return run().unsetLink().run();
    const url = /^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`;
    if (isSafeHref(url)) run().extendMarkRange('link').setLink({ href: url }).run();
    setPanel(null);
  }

  return (
    <div className="relative">
      {editor.isEmpty && (
        <span
          aria-hidden
          className="pointer-events-none absolute text-base leading-relaxed text-muted-foreground/60"
        >
          Write something here…
        </span>
      )}
      <EditorContent editor={editor} />
      <BubbleMenu
        editor={editor}
        options={{ placement: 'bottom-start' }}
        className="z-50 flex flex-col items-start gap-1"
      >
        <div
          role="toolbar"
          aria-label="Text formatting"
          className="flex items-center gap-0.5 rounded-xl border bg-popover p-1 text-popover-foreground shadow-lg"
          // Keep the text selected while clicking the toolbar.
          onMouseDown={(e) => e.preventDefault()}
        >
          <button
            type="button"
            className={item}
            aria-expanded={panel === 'text'}
            onClick={() => toggle('text')}
          >
            Text ▾
          </button>
          <button
            type="button"
            className={item}
            aria-expanded={panel === 'color'}
            onClick={() => toggle('color')}
          >
            Color ▾
          </button>
          <span className="mx-1 h-5 w-px bg-border" />
          {marks.map((m) => (
            <button
              key={m.name}
              type="button"
              className={item}
              aria-label={m.label}
              aria-pressed={state?.[m.name]}
              onClick={m.on}
            >
              {m.glyph}
            </button>
          ))}
          <span className="mx-1 h-5 w-px bg-border" />
          <button
            type="button"
            className={item}
            aria-pressed={state?.link}
            aria-expanded={panel === 'link'}
            onClick={() => {
              setHref(editor.getAttributes('link').href ?? '');
              toggle('link');
            }}
          >
            Link
          </button>
        </div>
        {panel && (
          <div
            data-rte-panel
            className="rounded-xl border bg-popover p-1 text-popover-foreground shadow-lg"
          >
            {panel === 'text' && (
              <div className="flex flex-col" onMouseDown={(e) => e.preventDefault()}>
                <button
                  type="button"
                  className={cn(item, 'justify-start')}
                  onClick={() => run().setParagraph().run()}
                >
                  Normal
                </button>
                {([1, 2, 3] as const).map((level) => (
                  <button
                    key={level}
                    type="button"
                    className={cn(item, 'justify-start')}
                    onClick={() => run().setHeading({ level }).run()}
                  >
                    Heading {level}
                  </button>
                ))}
              </div>
            )}
            {panel === 'color' && (
              <div className="flex flex-col gap-1 p-1" onMouseDown={(e) => e.preventDefault()}>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    className={item}
                    aria-label="Default text colour"
                    onClick={() => run().unsetColor().run()}
                  >
                    A
                  </button>
                  {TEXT_COLORS.map((color) => (
                    <button
                      key={color}
                      type="button"
                      className={cn(item, 'font-semibold')}
                      style={{ color }}
                      aria-label={`Text colour ${color}`}
                      onClick={() => run().setColor(color).run()}
                    >
                      A
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    className={item}
                    aria-label="No highlight"
                    onClick={() => run().unsetHighlight().run()}
                  >
                    ✕
                  </button>
                  {HIGHLIGHT_COLORS.map((color) => (
                    <button
                      key={color}
                      type="button"
                      className="size-9 rounded-md border"
                      style={{ background: color }}
                      aria-label={`Highlight ${color}`}
                      onClick={() => run().setHighlight({ color }).run()}
                    />
                  ))}
                </div>
              </div>
            )}
            {panel === 'link' && (
              <form
                className="flex items-center gap-1"
                onSubmit={(e) => {
                  e.preventDefault();
                  applyLink();
                }}
              >
                <input
                  autoFocus
                  aria-label="Link URL"
                  className="h-9 w-56 rounded-md bg-muted px-3 text-sm outline-none"
                  placeholder="https://…  (empty removes it)"
                  value={href}
                  onChange={(e) => setHref(e.target.value)}
                />
                <button type="submit" className={item}>
                  Apply
                </button>
              </form>
            )}
          </div>
        )}
      </BubbleMenu>
    </div>
  );
}
