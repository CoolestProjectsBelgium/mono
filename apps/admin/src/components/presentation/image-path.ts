/**
 * A PresentationSlide's `imagePath` is relative to the event's presentation
 * folder (`UPLOAD_ROOT/presentations/<eventId>/`), and presentation assets
 * live in its `assets/` subfolder, so picking an asset stores
 * `assets/<filename>`. The API renders that as the slide background.
 */
export const ASSETS_PREFIX = 'assets/';

export interface ImagePathOption {
  value: string;
  label: string;
}

export function assetImagePath(filename: string): string {
  return `${ASSETS_PREFIX}${filename}`;
}

/**
 * Dropdown options: no image, then every asset. A current value that is not
 * one of the assets (an image uploaded for this slide alone, or an asset
 * deleted since) stays selectable, so opening the form changes nothing.
 */
export function imagePathOptions(
  filenames: string[],
  current: string,
): ImagePathOption[] {
  const options: ImagePathOption[] = [
    { value: '', label: 'No background image' },
    ...filenames.map((filename) => ({
      value: assetImagePath(filename),
      label: filename,
    })),
  ];
  if (current && !options.some((option) => option.value === current)) {
    options.push({
      value: current,
      label: `${current} (current, not an asset)`,
    });
  }
  return options;
}
