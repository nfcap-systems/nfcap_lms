import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { renderRichText } from '@/lib/rich-text';

const html = (content: string) =>
  renderToStaticMarkup(renderRichText(content) as React.ReactElement);
const doc = (...content: unknown[]) => JSON.stringify({ type: 'doc', content });
const para = (text: string, ...marks: unknown[]) => ({
  type: 'paragraph',
  content: [{ type: 'text', text, marks }],
});

describe('renderRichText', () => {
  it('returns null for plain text, so old blocks render as they always did', () => {
    expect(renderRichText('Knee pads and a moisture meter.')).toBeNull();
    expect(renderRichText('<script>alert(1)</script>')).toBeNull();
    expect(renderRichText('{"not":"a doc"}')).toBeNull();
  });

  it('renders headings and marks', () => {
    const out = html(
      doc(
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Tools' }] },
        para('pads', { type: 'bold' }, { type: 'italic' }),
      ),
    );
    expect(out).toContain('>Tools</h2>');
    expect(out).toContain('<strong>');
    expect(out).toContain('<em>');
  });

  it('escapes markup inside text', () => {
    expect(html(doc(para('<script>alert(1)</script>')))).not.toContain('<script>');
  });

  it('keeps http(s) links and drops javascript: ones', () => {
    const link = (href: string) => doc(para('go', { type: 'link', attrs: { href } }));
    expect(html(link('https://example.com'))).toContain('href="https://example.com"');
    expect(html(link('javascript:alert(1)'))).not.toContain('<a');
  });

  it('drops unknown nodes', () => {
    expect(html(doc({ type: 'iframe', attrs: { src: 'x' } }, para('ok')))).not.toContain('iframe');
  });

  it('keeps colours from the fixed set and drops any other', () => {
    const color = (c: string) => doc(para('x', { type: 'textStyle', attrs: { color: c } }));
    expect(html(color('#dc2626'))).toContain('color:#dc2626');
    expect(html(color('url(//evil)'))).not.toContain('evil');
    expect(html(doc(para('x', { type: 'highlight', attrs: { color: 'red;x' } })))).not.toContain(
      'red',
    );
  });
});
