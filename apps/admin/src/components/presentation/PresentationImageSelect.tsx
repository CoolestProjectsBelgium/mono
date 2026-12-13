import React, { useEffect, useMemo, useState } from 'react';
import { ApiClient, type EditPropertyProps } from 'adminjs';
import { Box, FormGroup, Label, Select, Text } from '@adminjs/design-system';
import type { PresentationAssetsOverview } from '../presentation-assets/handler.js';
import {
  ASSETS_PREFIX,
  imagePathOptions,
  type ImagePathOption,
} from './image-path.js';

const api = new ApiClient();

const optionThumbnailStyle: React.CSSProperties = {
  width: '32px',
  height: '32px',
  objectFit: 'contain',
  flex: '0 0 32px',
  border: '1px solid #e5e7eb',
  borderRadius: '3px',
  background: '#ffffff',
};

const previewStyle: React.CSSProperties = {
  display: 'block',
  maxWidth: '320px',
  maxHeight: '180px',
  objectFit: 'contain',
  border: '1px solid #e5e7eb',
  borderRadius: '4px',
  background: '#ffffff',
};

/**
 * Edit field for a PresentationSlide's `imagePath` (the slide's background):
 * a dropdown of this event's presentation assets instead of a free-text path,
 * with a thumbnail per option and a preview of the selected image.
 * Upload new images on the Presentation assets page.
 */
const PresentationImageSelect: React.FC<EditPropertyProps> = ({
  property,
  record,
  onChange,
}) => {
  const current = String(record?.params?.[property.path] ?? '');
  const [filenames, setFilenames] = useState<string[]>([]);
  // Option value (`assets/<filename>`) → image URL on the API.
  const [thumbnails, setThumbnails] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await api.getPage({ pageName: 'PresentationAssets' });
        const data = response.data as PresentationAssetsOverview;
        if (!cancelled) {
          setFilenames(data.assets.map((asset) => asset.filename));
          setThumbnails(
            Object.fromEntries(
              data.assets
                .filter((asset) => asset.thumbnailUrl)
                .map((asset) => [
                  `${ASSETS_PREFIX}${asset.filename}`,
                  asset.thumbnailUrl as string,
                ]),
            ),
          );
        }
      } catch (err) {
        console.error('Failed to load presentation assets:', err);
        if (!cancelled) {
          setError('Unable to load the presentation assets.');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const options = useMemo(
    () => imagePathOptions(filenames, current),
    [filenames, current],
  );
  const selected =
    options.find((option) => option.value === current) ?? options[0];

  return (
    <FormGroup>
      <Label htmlFor={property.path}>{property.label}</Label>
      <Select
        inputId={property.path}
        value={selected}
        options={options}
        isLoading={loading}
        onChange={(option: ImagePathOption | null) =>
          onChange(property.path, option?.value ?? '')
        }
        formatOptionLabel={(data: unknown) => {
          // react-select hands options over untyped.
          const option = data as ImagePathOption;
          return (
            <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              {thumbnails[option.value] && (
                <img
                  src={thumbnails[option.value]}
                  alt=""
                  loading="lazy"
                  style={optionThumbnailStyle}
                />
              )}
              <span>{option.label}</span>
            </span>
          );
        }}
      />
      {thumbnails[current] && (
        <Box mt="default">
          <img
            src={thumbnails[current]}
            alt={`Background image ${selected?.label ?? ''}`}
            style={previewStyle}
          />
        </Box>
      )}
      {error && (
        <Text color="error" mt="sm">
          {error}
        </Text>
      )}
      {!loading && !error && filenames.length === 0 && (
        <Box mt="sm">
          <Text color="grey60">
            No presentation assets yet: upload images on the Presentation assets
            page.
          </Text>
        </Box>
      )}
    </FormGroup>
  );
};

export default PresentationImageSelect;
