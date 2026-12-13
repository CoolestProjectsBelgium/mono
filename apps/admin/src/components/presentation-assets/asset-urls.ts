import type { PresentationAssetsOverview } from './handler.js';

/**
 * URL of an asset's image on the API (`GET /admin/presentation-assets/:filename`),
 * loaded by the browser with the staff cookie, like attachment thumbnails.
 * `v` changes when the file is replaced under the same name, so the browser
 * does not keep showing the old one.
 */
export function presentationAssetUrl(
  apiBaseUrl: string,
  filename: string,
  uploadedAt: string,
): string {
  const base = apiBaseUrl.replace(/\/+$/, '');
  const version = Date.parse(uploadedAt);
  const query = Number.isFinite(version) ? `?v=${version}` : '';
  return `${base}/admin/presentation-assets/${encodeURIComponent(filename)}${query}`;
}

/** Adds `thumbnailUrl` to every asset of an overview from the API. */
export function withThumbnailUrls(
  overview: PresentationAssetsOverview,
  apiBaseUrl: string,
): PresentationAssetsOverview {
  return {
    ...overview,
    assets: overview.assets.map((asset) => ({
      ...asset,
      thumbnailUrl: presentationAssetUrl(
        apiBaseUrl,
        asset.filename,
        asset.uploadedAt,
      ),
    })),
  };
}
