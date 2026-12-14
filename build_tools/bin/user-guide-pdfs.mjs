#!/usr/bin/env node
// Builds docs/gebruikers/pdf/*.pdf from the Dutch user guide.
// Needs Chrome or Chromium: set CHROME_PATH, or have google-chrome, chromium
// or chromium-browser on the PATH. Run from the repo root:
//   npm run docs:pdf [-- --out <dir>]
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { pdfName, renderGuideHtml } from '../lib/user-guide-html.mjs';

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const GUIDE_DIR = path.join(ROOT, 'docs/gebruikers');
const LOGO = path.join(
  ROOT,
  'apps/registration/public/logo-coolest-projects-belgium.png',
);

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    'google-chrome',
    'chromium',
    'chromium-browser',
  ];
  for (const candidate of candidates.filter(Boolean)) {
    const probe = spawnSync(candidate, ['--version'], { encoding: 'utf8' });
    if (probe.status === 0) return candidate;
  }
  return null;
}

const outIndex = process.argv.indexOf('--out');
const outDir =
  outIndex > -1
    ? path.resolve(process.argv[outIndex + 1])
    : path.join(GUIDE_DIR, 'pdf');

const chrome = findChrome();
if (!chrome) {
  console.error('Chrome or Chromium not found; set CHROME_PATH.');
  process.exit(1);
}

const pages = readdirSync(GUIDE_DIR)
  .filter((name) => name.endsWith('.md'))
  .sort();
const guidePages = new Set(pages);
// Screenshots are embedded, so the HTML in the temp dir needs no files next to it.
function imageDataUri(src) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(src)) return src;
  const file = path.resolve(GUIDE_DIR, src);
  if (!file.startsWith(`${GUIDE_DIR}${path.sep}`)) {
    throw new Error(`Image outside the guide: ${src}`);
  }
  const type = path.extname(file) === '.png' ? 'image/png' : 'image/jpeg';
  return `data:${type};base64,${readFileSync(file).toString('base64')}`;
}

const logoDataUri = `data:image/png;base64,${readFileSync(LOGO).toString('base64')}`;
const work = mkdtempSync(path.join(os.tmpdir(), 'user-guide-'));
mkdirSync(outDir, { recursive: true });

let failed = 0;
try {
  for (const page of pages) {
    const html = renderGuideHtml(
      readFileSync(path.join(GUIDE_DIR, page), 'utf8'),
      {
        guidePages,
        logoDataUri,
        imageSrc: imageDataUri,
      },
    );
    const htmlFile = path.join(work, page.replace(/\.md$/, '.html'));
    writeFileSync(htmlFile, html);
    const pdfFile = path.join(outDir, pdfName(page));
    const result = spawnSync(
      chrome,
      [
        '--headless',
        '--disable-gpu',
        '--no-sandbox',
        '--no-pdf-header-footer',
        `--user-data-dir=${path.join(work, 'profile')}`,
        `--print-to-pdf=${pdfFile}`,
        pathToFileURL(htmlFile).href,
      ],
      { encoding: 'utf8' },
    );
    if (result.status === 0) {
      console.log(`${path.relative(ROOT, pdfFile)}`);
    } else {
      failed += 1;
      console.error(`Failed: ${page}\n${result.stderr}`);
    }
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
