/**
 * Where the admin serves TinyMCE (the email template editor) from: its own
 * copy of the `tinymce` package, not a CDN. Shared by the server route in
 * `src/tinymce-static.ts` and the editor in `EmailTemplates.tsx`.
 */
export const TINYMCE_BASE_URL = '/admin/frontend/tinymce';

export const TINYMCE_SCRIPT_URL = `${TINYMCE_BASE_URL}/tinymce.min.js`;
