import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import type { NextFunction, Request, Response } from 'express';
import {
  GOOGLE_ROBOTO_LINK,
  LOCAL_ROBOTO_LINKS,
  localFontsMiddleware,
  robotoDir,
  useLocalFonts,
} from './local-fonts.js';

const require = createRequire(import.meta.url);
const adminjsFrontend = path.join(
  path.dirname(require.resolve('adminjs')),
  'lib',
  'frontend',
);

test('AdminJS templates still contain the exact Google Fonts link we replace', () => {
  for (const template of ['layout-template.js', 'login-template.js']) {
    const source = readFileSync(path.join(adminjsFrontend, template), 'utf8');
    assert.ok(
      source.includes(GOOGLE_ROBOTO_LINK),
      `${template} changed: update GOOGLE_ROBOTO_LINK in local-fonts.ts`,
    );
  }
});

test('replaces the Google link with local Roboto stylesheets', () => {
  const html = `<head>\n      ${GOOGLE_ROBOTO_LINK}\n</head>`;
  const result = useLocalFonts(html);
  assert.ok(!result.includes(GOOGLE_ROBOTO_LINK));
  assert.ok(result.includes(LOCAL_ROBOTO_LINKS));
  assert.match(result, /\/admin\/frontend\/fonts\/roboto\/400\.css/);
});

test('every local Roboto stylesheet exists in the installed package', () => {
  for (const weight of [300, 400, 500, 700]) {
    assert.ok(existsSync(path.join(robotoDir(), `${weight}.css`)));
  }
});

test('the middleware rewrites string bodies and leaves others alone', () => {
  const sent: unknown[] = [];
  const res = {
    send(body?: unknown) {
      sent.push(body);
      return this;
    },
  } as unknown as Response;
  let called = false;
  localFontsMiddleware({} as Request, res, (() => {
    called = true;
  }) as NextFunction);
  assert.ok(called);

  res.send(`<html>${GOOGLE_ROBOTO_LINK}</html>`);
  const buffer = Buffer.from('binary');
  res.send(buffer);
  assert.ok(!String(sent[0]).includes(GOOGLE_ROBOTO_LINK));
  assert.ok(String(sent[0]).includes(LOCAL_ROBOTO_LINKS));
  assert.equal(sent[1], buffer);
});
