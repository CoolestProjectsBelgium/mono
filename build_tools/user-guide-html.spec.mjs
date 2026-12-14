import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  REPO_DOCS_URL,
  pageTitle,
  pdfName,
  renderGuideHtml,
  rewriteHref,
} from './lib/user-guide-html.mjs';

const pages = new Set(['README.md', 'jury.md']);

test('links to another guide page point to its PDF', () => {
  assert.equal(rewriteHref('jury.md', pages), 'jury.pdf');
  assert.equal(rewriteHref('jury.md#inloggen', pages), 'jury.pdf#inloggen');
});

test('the overview page is called overzicht.pdf', () => {
  assert.equal(pdfName('README.md'), 'overzicht.pdf');
  assert.equal(pdfName('jury.md'), 'jury.pdf');
  assert.equal(rewriteHref('README.md', pages), 'overzicht.pdf');
});

test('other relative docs links go to GitHub', () => {
  assert.equal(
    rewriteHref('../README.md', pages),
    `${REPO_DOCS_URL}/README.md`,
  );
  assert.equal(
    rewriteHref('../apps/presentation.md#setup', pages),
    `${REPO_DOCS_URL}/apps/presentation.md#setup`,
  );
});

test('absolute links and anchors are kept', () => {
  assert.equal(
    rewriteHref('https://voting.coolestprojects.be', pages),
    'https://voting.coolestprojects.be',
  );
  assert.equal(
    rewriteHref('mailto:info@coderdojobelgium.be', pages),
    'mailto:info@coderdojobelgium.be',
  );
  assert.equal(rewriteHref('#top', pages), '#top');
});

test('title comes from the first heading', () => {
  assert.equal(
    pageTitle('intro\n# Handleiding voor juryleden\n## Inloggen'),
    'Handleiding voor juryleden',
  );
  assert.equal(pageTitle('no heading'), 'Coolest Projects Belgium');
});

test('renders a printable Dutch document with rewritten links, tables and escaped HTML', () => {
  const html = renderGuideHtml(
    '# Gids <b>x</b>\n\nZie [jury](jury.md) en https://eventguide.coolestprojects.be.\n\n| A | B |\n|---|---|\n| 1 | 2 |\n',
    { guidePages: pages, logoDataUri: 'data:image/png;base64,AAAA' },
  );
  assert.match(html, /<html lang="nl">/);
  assert.match(html, /<title>Gids &lt;b&gt;x&lt;\/b&gt;<\/title>/);
  assert.match(html, /<a href="jury.pdf">jury<\/a>/);
  assert.match(html, /<a href="https:\/\/eventguide.coolestprojects.be">/);
  assert.match(html, /<table>/);
  assert.match(html, /<img src="data:image\/png;base64,AAAA"/);
  assert.doesNotMatch(html, /<b>x<\/b>/);
});

test('image sources go through imageSrc', () => {
  const html = renderGuideHtml('![De kaart](img/kaart.png)', {
    guidePages: pages,
    imageSrc: (src) => `data:image/png;base64,${src.length}`,
  });
  assert.match(html, /<img src="data:image\/png;base64,13" alt="De kaart">/);
});
