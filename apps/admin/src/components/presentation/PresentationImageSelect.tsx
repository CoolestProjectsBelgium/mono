import React, { useEffect, useMemo, useState } from 'react';
import { ApiClient, type EditPropertyProps } from 'adminjs';
import { Box, FormGroup, Label, Select, Text } from '@adminjs/design-system';
import type { PresentationAssetsOverview } from '../presentation-assets/handler.js';
import { imagePathOptions, type ImagePathOption } from './image-path.js';

const api = new ApiClient();

/**
 * Edit field for a PresentationSlide's `imagePath` (the slide's background):
 * a dropdown of this event's presentation assets instead of a free-text path.
 * Upload new images on the Presentation assets page.
 */
const PresentationImageSelect: React.FC<EditPropertyProps> = ({
  property,
  record,
  onChange,
}) => {
  const current = String(record?.params?.[property.path] ?? '');
  const [filenames, setFilenames] = useState<string[]>([]);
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
      />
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
