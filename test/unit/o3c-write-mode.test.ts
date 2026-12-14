import assert from 'node:assert/strict';
import test from 'node:test';
import { readFields } from '../../src/components/studio/write-panel';

const component = (tagName: string, inner: string, attributes: Record<string, string> = {}) => ({
  get: (key: string) => key === 'tagName' ? tagName : undefined,
  getAttributes: () => attributes,
  getInnerHTML: () => inner,
});

test('O3C-13 simple mode lists plain text, buttons and images; formatted text is kept for the canvas', () => {
  const items = [
    component('mj-text', 'A plain heading', { 'font-size': '28px' }),
    component('mj-text', 'Line one<br>Line &amp; two'),
    component('mj-text', 'Hello <strong>bold</strong> and <a href="https://x.test">link</a>'),
    component('mj-button', 'Read more', { href: 'https://example.test/read' }),
    component('mj-image', '', { src: 'data:image/svg+xml,x', alt: '' }),
  ];
  const fields = readFields({ getWrapper: () => ({ find: () => items }) } as never);
  assert.deepEqual(fields.map(field => field.kind), ['text', 'text', 'formatted', 'button', 'image']);
  assert.equal(fields[0].kind === 'text' && fields[0].heading, true);
  assert.equal(fields[1].kind === 'text' && fields[1].value, 'Line one\nLine & two');
  assert.equal(fields[3].kind === 'button' && fields[3].href, 'https://example.test/read');
  assert.equal(fields[4].kind === 'image' && fields[4].alt, '');
});

test('G11-31 inline destinations retain formatting, adjacent URLs and unsubscribe controls', async () => {
  const { inlineDestinations, replaceInlineDestination } = await import('../../src/components/studio/write-panel');
  const html = '<a href="{{unsubscribe_url}}">Leave</a> <a href="https://replace.invalid/action-2"><strong>Read</strong></a>';
  assert.deepEqual(inlineDestinations(html), [{ index: 1, value: 'https://replace.invalid/action-2' }]);
  const changed = replaceInlineDestination(html, 1, 'https://brand.test/a?x=1&y="2"');
  assert.equal(changed, html.replace('https://replace.invalid/action-2', 'https://brand.test/a?x=1&amp;y=&quot;2&quot;'));
});
