import { Fragment } from 'react';

/** Lesson text formatting. A text block's `content` is either plain text or, once it has
 * formatting, a Tiptap document as JSON
 * (docs/superpowers/specs/2026-12-16-course-editor-design.md, "Lesson canvas"). */

export const TEXT_COLORS = ['#dc2626', '#ea580c', '#16a34a', '#2563eb', '#9333ea'];
export const HIGHLIGHT_COLORS = ['#fef08a', '#bbf7d0', '#bfdbfe', '#fbcfe8'];

export const isSafeHref = (href: unknown): href is string =>
  typeof href === 'string' && /^https?:\/\//i.test(href);

type Mark = { type?: string; attrs?: { href?: unknown; color?: unknown } };
export type RichNode = {
  type?: string;
  text?: string;
  attrs?: { level?: unknown };
  marks?: Mark[];
  content?: RichNode[];
};

export function parseRichText(content: string): RichNode | null {
  if (!content.startsWith('{')) return null;
  try {
    const doc = JSON.parse(content);
    return doc?.type === 'doc' && Array.isArray(doc.content) ? doc : null;
  } catch {
    return null;
  }
}

function withMark(node: React.ReactNode, mark: Mark): React.ReactNode {
  const color = mark.attrs?.color as string;
  switch (mark.type) {
    case 'bold':
      return <strong>{node}</strong>;
    case 'italic':
      return <em>{node}</em>;
    case 'underline':
      return <u>{node}</u>;
    case 'strike':
      return <s>{node}</s>;
    case 'link':
      return isSafeHref(mark.attrs?.href) ? (
        <a href={mark.attrs.href} target="_blank" rel="noopener noreferrer" className="underline">
          {node}
        </a>
      ) : (
        node
      );
    case 'textStyle':
      return TEXT_COLORS.includes(color) ? <span style={{ color }}>{node}</span> : node;
    case 'highlight':
      return HIGHLIGHT_COLORS.includes(color) ? (
        <mark style={{ backgroundColor: color, color: 'inherit' }}>{node}</mark>
      ) : (
        node
      );
    default:
      return node;
  }
}

const headings = {
  1: ['h1', 'text-xl font-semibold'],
  2: ['h2', 'text-lg font-semibold'],
  3: ['h3', 'text-base font-semibold'],
} as const;

function renderNode(node: RichNode, key: number): React.ReactNode {
  const children = Array.isArray(node.content) ? node.content.map(renderNode) : null;
  switch (node.type) {
    case 'text':
      return <Fragment key={key}>{(node.marks ?? []).reduce(withMark, node.text ?? '')}</Fragment>;
    case 'hardBreak':
      return <br key={key} />;
    case 'paragraph':
      return (
        <p key={key} className="min-h-[1lh]">
          {children}
        </p>
      );
    case 'heading': {
      const [Tag, className] = headings[node.attrs?.level as 1 | 2 | 3] ?? headings[3];
      return (
        <Tag key={key} className={className}>
          {children}
        </Tag>
      );
    }
    default:
      return null;
  }
}

/** React elements for a formatted block, built from an allowlist (no HTML injection), or null
 * when `content` is plain text and the caller should print it as-is. */
export function renderRichText(content: string): React.ReactNode {
  const doc = parseRichText(content);
  if (!doc) return null;
  return (
    <div className="flex flex-col gap-2 text-base leading-relaxed break-words whitespace-pre-wrap text-[var(--ink)]">
      {doc.content!.map(renderNode)}
    </div>
  );
}
