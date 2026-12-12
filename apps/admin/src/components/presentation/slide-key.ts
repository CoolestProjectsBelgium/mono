/**
 * Deck slide keys come from `PresentationService` in apps/api:
 * `slide-<configId>` for a single slide, `slide-<configId>-<recordId>` for
 * one slide per project. Parsing them lets the carousel jump from the slide
 * on screen to the template (PresentationSlide row) it was rendered from.
 */
export interface ParsedSlideKey {
  configId: number;
  recordId: number | null;
}

export function parseSlideKey(key: string): ParsedSlideKey | null {
  const match = /^slide-(\d+)(?:-(\d+))?$/.exec(key);
  if (!match) {
    return null;
  }
  return {
    configId: Number(match[1]),
    recordId: match[2] === undefined ? null : Number(match[2]),
  };
}

/**
 * AdminJS id of the PresentationSlide resource. The Sequelize adapter uses the
 * table name (plural), not the model name: 'PresentationSlide' makes every
 * quick-edit save fail with "There are no resources with given id".
 */
export const PRESENTATION_SLIDE_RESOURCE_ID = 'PresentationSlides';

/** Query parameter the PresentationSlide "Edit HTML" action links with. */
export const EDIT_SLIDE_QUERY_PARAM = 'slide';

/** Presentation page link that opens the editor on one slide template. */
export function presentationEditUrl(
  rootPath: string,
  slideId: number | string,
): string {
  return `${rootPath}/pages/Presentation?${EDIT_SLIDE_QUERY_PARAM}=${encodeURIComponent(String(slideId))}`;
}
