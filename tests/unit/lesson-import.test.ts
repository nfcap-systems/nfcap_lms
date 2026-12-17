import { describe, expect, it } from 'vitest';
import { htmlToBlocks, textToBlocks } from '@/lib/lesson-import';
import { parseRichText } from '@/lib/rich-text';

describe('htmlToBlocks', () => {
  it('maps headings, h4-h6 to header-3', () => {
    const b = htmlToBlocks('<h1>A</h1><h2>B</h2><h5>C</h5>');
    expect(b.map((x) => [x.type, x.content])).toEqual([
      ['header-1', 'A'],
      ['header-2', 'B'],
      ['header-3', 'C'],
    ]);
  });

  it('keeps bold as Tiptap JSON, plain paragraphs as plain text', () => {
    const [rich, plain] = htmlToBlocks('<p>Hi <strong>there</strong></p><p>Plain</p>');
    const doc = parseRichText(rich.content);
    expect(doc).not.toBeNull();
    expect(JSON.stringify(doc)).toContain('"bold"');
    expect(plain).toMatchObject({ type: 'text', content: 'Plain' });
  });

  it('maps lists to items', () => {
    const [ul, ol] = htmlToBlocks('<ul><li>a</li><li>b</li></ul><ol><li>c</li></ol>');
    expect(ul).toMatchObject({ type: 'bullet-list', items: ['a', 'b'] });
    expect(ol).toMatchObject({ type: 'numbered-list', items: ['c'] });
  });

  it('keeps special characters literal and skips empty paragraphs', () => {
    const b = htmlToBlocks('<p>a &lt; b &amp; c</p><p></p>');
    expect(b).toHaveLength(1);
    expect(b[0].content).toBe('a < b & c');
  });
});

describe('textToBlocks', () => {
  it('splits on blank lines and joins single newlines', () => {
    const b = textToBlocks('one\n\ntwo\nlines');
    expect(b.map((x) => x.content)).toEqual(['one', 'two lines']);
  });
  it('returns nothing for blank text', () => {
    expect(textToBlocks('  ')).toEqual([]);
  });
});

describe('nested lists', () => {
  it('keeps nesting as leading tabs and still reads the text after a nested list', () => {
    const html =
      '<ol><li>One<ul><li>Sub a</li><li>Sub b</li></ul></li><li>Two</li></ol><p>After</p>';
    const blocks = htmlToBlocks(html);
    expect(blocks[0]).toMatchObject({ type: 'numbered-list', items: ['One', '\tSub a', '\tSub b', 'Two'] });
    expect(blocks[1].content).toBe('After');
  });
});
