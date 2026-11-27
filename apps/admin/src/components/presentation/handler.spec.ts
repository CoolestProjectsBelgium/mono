import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

test('handler reads slide configs directly and proxies deck rendering through the Nest API', () => {
  const handlerPath = fileURLToPath(new URL('./handler.ts', import.meta.url));
  const source = readFileSync(handlerPath, 'utf8');

  assert.match(source, /PresentationSlide\.findAll/);
  assert.match(source, /api\.get<\{/);
  assert.match(source, /'\/admin\/presentation-slides\/preview'/);
  assert.match(source, /action === 'load-projects'/);
  assert.match(source, /'\/admin\/presentation-slides\/preview\/projects'/);
  assert.match(source, /action === 'preview'/);
  assert.match(source, /api\.post<\{\s*html: string\s*\}>/);
  assert.match(source, /'\/admin\/presentation-slides\/preview\/draft'/);
  // Carousel slides come back as HTML one at a time (shown via srcdoc), not
  // as image URLs the browser loads from the API.
  assert.match(source, /action === 'slide-html'/);
  assert.match(
    source,
    /\/admin\/presentation-slides\/preview\/\$\{encodeURIComponent\(key\)\}\/html/,
  );
  assert.doesNotMatch(source, /\/image/);
});
