// Renders a page of the Dutch user guide (docs/gebruikers/*.md) as a
// standalone, printable HTML document. build_tools/bin/user-guide-pdfs.mjs
// prints it to PDF with headless Chrome.
import MarkdownIt from 'markdown-it';

export const REPO_DOCS_URL =
  'https://github.com/CoolestProjectsBelgium/mono/blob/main/docs';

const md = new MarkdownIt({ html: false, linkify: true, typographer: false });

/**
 * The PDF file name for a guide page: README.md is the overview page.
 * @param {string} page e.g. 'jury.md'
 */
export function pdfName(page) {
  return page === 'README.md' ? 'overzicht.pdf' : page.replace(/\.md$/, '.pdf');
}

/**
 * Where a link in a guide page should point in the PDF: another guide page
 * becomes its PDF next to it, any other relative docs link goes to GitHub,
 * and absolute links and anchors stay as they are.
 * @param {string} href
 * @param {Set<string>} guidePages file names in docs/gebruikers, e.g. 'jury.md'
 */
export function rewriteHref(href, guidePages) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('#')) return href;
  const [file, hash = ''] = href.split('#');
  const anchor = hash ? `#${hash}` : '';
  if (guidePages.has(file)) return `${pdfName(file)}${anchor}`;
  const target = new URL(file, `${REPO_DOCS_URL}/gebruikers/`).href;
  return `${target}${anchor}`;
}

/** @param {string} markdown */
export function pageTitle(markdown) {
  const heading = /^#\s+(.+)$/m.exec(markdown);
  return heading ? heading[1].trim() : 'Coolest Projects Belgium';
}

const STYLE = `
@page { size: A4; margin: 18mm 16mm 20mm; }
* { box-sizing: border-box; }
body { font-family: "Segoe UI", "Helvetica Neue", Arial, sans-serif; font-size: 10.5pt;
  line-height: 1.5; color: #1f2937; margin: 0; }
header { display: flex; align-items: center; gap: 12px; border-bottom: 3px solid #00AEA9;
  padding-bottom: 8px; margin-bottom: 18px; }
header img { height: 44px; }
header span { font-size: 9pt; color: #6b7280; }
h1 { font-size: 20pt; color: #00807c; margin: 0 0 10px; }
h2 { font-size: 14pt; color: #00807c; margin: 22px 0 6px; break-after: avoid; }
h3 { font-size: 11.5pt; margin: 16px 0 4px; break-after: avoid; }
p, li { orphans: 3; widows: 3; }
ul, ol { padding-left: 22px; }
li { margin: 2px 0; }
a { color: #00807c; }
code { font-family: Consolas, "DejaVu Sans Mono", monospace; font-size: 9.5pt;
  background: #f1f5f9; padding: 0 3px; border-radius: 3px; }
table { border-collapse: collapse; width: 100%; margin: 8px 0 12px; font-size: 9.5pt; }
th, td { border: 1px solid #d1d5db; padding: 5px 7px; text-align: left; vertical-align: top; }
th { background: #e6f7f6; }
tr { break-inside: avoid; }
main img { display: block; max-width: 100%; max-height: 150mm; margin: 8px auto 14px;
  border: 1px solid #e5e7eb; border-radius: 6px; }
main p:has(> img) { break-inside: avoid; }
`;

/**
 * @param {string} markdown
 * @param {{ guidePages: Set<string>, logoDataUri?: string, imageSrc?: (src: string) => string }} options
 *   imageSrc maps an image path from the Markdown (e.g. img/jury.png) to what the PDF loads.
 */
export function renderGuideHtml(
  markdown,
  { guidePages, logoDataUri, imageSrc },
) {
  const env = {};
  const tokens = md.parse(markdown, env);
  for (const token of tokens) {
    for (const child of token.children ?? []) {
      if (child.type === 'image' && imageSrc) {
        child.attrSet('src', imageSrc(child.attrGet('src') ?? ''));
      }
      if (child.type === 'link_open') {
        child.attrSet(
          'href',
          rewriteHref(child.attrGet('href') ?? '', guidePages),
        );
      }
    }
  }
  const body = md.renderer.render(tokens, md.options, env);
  const title = md.utils.escapeHtml(pageTitle(markdown));
  const logo = logoDataUri
    ? `<img src="${logoDataUri}" alt="Coolest Projects Belgium">`
    : '';
  return `<!DOCTYPE html>
<html lang="nl">
<head>
<meta charset="utf-8">
<title>${title}</title>
<style>${STYLE}</style>
</head>
<body>
<header>${logo}<span>Gebruikershandleiding Coolest Projects Belgium</span></header>
<main>
${body}</main>
</body>
</html>
`;
}
