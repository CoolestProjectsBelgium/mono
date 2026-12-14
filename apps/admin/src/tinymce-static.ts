import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

/**
 * Directory of the admin's own `tinymce` package (pinned in package.json).
 * AdminJS's design system ships an older TinyMCE elsewhere in node_modules;
 * resolving from this file always finds the admin's copy.
 */
export function tinymceDir(): string {
  return path.dirname(require.resolve('tinymce/package.json'));
}
