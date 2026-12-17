/** Turns extracted Word HTML / PDF text into lesson blocks (docs/superpowers/specs/2026-12-17-lesson-import-and-files-design.md).
 * Output is mammoth's simple machine-made HTML, so a small tokenizer is enough (no parser dep). */

export type ImportedBlock = {
  type: 'text' | 'header-1' | 'header-2' | 'header-3' | 'bullet-list' | 'numbered-list';
  content: string;
  items: string[];
};

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  nbsp: ' ',
};
const decode = (s: string) =>
  s.replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });

type Mark = { type: 'bold' | 'italic' };
type Run = { text: string; marks: Mark[] };

/** Inline html → text runs, tracking bold/italic; every other tag is dropped. */
function runs(html: string): Run[] {
  const out: Run[] = [];
  let bold = 0;
  let italic = 0;
  for (const part of html.split(/(<[^>]+>)/)) {
    if (!part) continue;
    const tag = /^<(\/?)([a-z0-9]+)/i.exec(part);
    if (tag) {
      const open = !tag[1];
      const name = tag[2].toLowerCase();
      if (name === 'strong' || name === 'b') bold += open ? 1 : -1;
      else if (name === 'em' || name === 'i') italic += open ? 1 : -1;
      else if (name === 'br') out.push({ text: '\n', marks: [] });
      continue;
    }
    const marks: Mark[] = [];
    if (bold > 0) marks.push({ type: 'bold' });
    if (italic > 0) marks.push({ type: 'italic' });
    out.push({ text: decode(part), marks });
  }
  return out;
}

const plain = (rs: Run[]) => rs.map((r) => r.text).join('');

function paragraph(html: string): ImportedBlock | null {
  const rs = runs(html);
  if (!plain(rs).trim()) return null;
  if (!rs.some((r) => r.marks.length)) {
    return { type: 'text', content: plain(rs).trim(), items: [] };
  }
  const doc = {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: rs
          .filter((r) => r.text)
          .map((r) => ({ type: 'text', text: r.text, ...(r.marks.length && { marks: r.marks }) })),
      },
    ],
  };
  return { type: 'text', content: JSON.stringify(doc), items: [] };
}

export function htmlToBlocks(html: string): ImportedBlock[] {
  const blocks: ImportedBlock[] = [];
  const re = /<(h[1-6]|p|ul|ol)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi;
  for (const m of html.matchAll(re)) {
    const tag = m[1].toLowerCase();
    const inner = m[2];
    if (tag === 'p') {
      const b = paragraph(inner);
      if (b) blocks.push(b);
    } else if (tag === 'ul' || tag === 'ol') {
      const items = [...inner.matchAll(/<li(?:\s[^>]*)?>([\s\S]*?)<\/li>/gi)]
        .map((li) => plain(runs(li[1])).trim())
        .filter(Boolean);
      if (items.length) {
        blocks.push({
          type: tag === 'ul' ? 'bullet-list' : 'numbered-list',
          content: '',
          items,
        });
      }
    } else {
      const text = plain(runs(inner)).trim();
      if (text) {
        const level = Math.min(Number(tag[1]), 3) as 1 | 2 | 3;
        blocks.push({ type: `header-${level}`, content: text, items: [] });
      }
    }
  }
  return blocks;
}

/** shortcut: PDF has no structure, so every paragraph is plain text; lines inside a paragraph are joined. */
export function textToBlocks(text: string): ImportedBlock[] {
  return text
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s*\n\s*/g, ' ').trim())
    .filter(Boolean)
    .map((content) => ({ type: 'text' as const, content, items: [] }));
}
