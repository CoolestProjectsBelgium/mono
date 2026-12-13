import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { ApiClient } from 'adminjs';
import {
  Box,
  Button,
  FormGroup,
  H2,
  H3,
  Label,
  Select,
  Text,
  TextArea,
} from '@adminjs/design-system';
import type {
  DeckSlideSummary,
  PresentationPageData,
  PresentationSlideConfig,
  ProjectOption,
} from './handler.js';
import { ScaledHtmlFrame } from '../shared/ScaledHtmlFrame.js';
import {
  EDIT_SLIDE_QUERY_PARAM,
  PRESENTATION_SLIDE_RESOURCE_ID,
  parseSlideKey,
} from './slide-key.js';

const api = new ApiClient();
/** Slides are authored on (and the admin is sent) the canonical 1920x1080 canvas. */
const SLIDE_WIDTH = 1920;
const SLIDE_HEIGHT = 1080;
const DEFAULT_SLIDE_SECONDS = 5;

const Presentation: React.FC = () => {
  const [configs, setConfigs] = useState<PresentationSlideConfig[]>([]);
  const [slides, setSlides] = useState<DeckSlideSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [playing, setPlaying] = useState(true);

  const [selectedConfig, setSelectedConfig] = useState<{
    value: string;
    label: string;
  } | null>(null);
  const [draftBody, setDraftBody] = useState('');
  const [projectOptions, setProjectOptions] = useState<ProjectOption[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<{
    value: string;
    label: string;
  } | null>(null);
  const [previewHtml, setPreviewHtml] = useState<string | null>(null);
  /** Slide HTML by `key:hash`, so playback does not refetch unchanged slides. */
  const [slideHtmlCache, setSlideHtmlCache] = useState<Record<string, string>>(
    {},
  );
  const [busy, setBusy] = useState(false);
  const editorRef = useRef<HTMLDivElement | null>(null);
  /** The `?slide=<id>` link (PresentationSlide "Edit HTML" action) opens once. */
  const slideQueryHandled = useRef(false);

  const configOptions = configs.map((config) => ({
    value: String(config.id),
    label: `${config.title} (#${config.id})`,
  }));

  const activeConfig =
    configs.find((config) => String(config.id) === selectedConfig?.value) ??
    null;
  const needsProjectPicker =
    activeConfig?.dataSource === 'projects' &&
    activeConfig?.cardinality === 'perRecord';

  const openEditor = useCallback(
    async (
      config: PresentationSlideConfig | null,
      projectId: number | null = null,
    ) => {
      setSelectedConfig(
        config
          ? {
              value: String(config.id),
              label: `${config.title} (#${config.id})`,
            }
          : null,
      );
      setSelectedProjectId(null);
      setPreviewHtml(null);
      setProjectOptions([]);
      setError(null);
      setDraftBody(config?.body ?? '');

      if (
        config &&
        config.dataSource === 'projects' &&
        config.cardinality === 'perRecord'
      ) {
        setBusy(true);
        try {
          const response = await api.getPage({
            pageName: 'Presentation',
            method: 'post',
            data: { action: 'load-projects' },
          });
          const data = response.data as PresentationPageData;
          const options = data.projectOptions ?? [];
          setProjectOptions(options);
          const project =
            projectId === null
              ? undefined
              : options.find((candidate) => candidate.id === projectId);
          if (project) {
            setSelectedProjectId({
              value: String(project.id),
              label: project.name,
            });
          }
        } catch (err) {
          console.error('Failed to load visible projects:', err);
          setError('Unable to load visible projects for this slide.');
        } finally {
          setBusy(false);
        }
      }
    },
    [],
  );

  const scrollToEditor = () => {
    // After React has rendered the editor for the newly selected slide.
    setTimeout(() => {
      editorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 100);
  };

  /** Opens the editor on the slide a `?slide=<id>` link names, once. */
  const openSlideFromQuery = useCallback(
    (loadedConfigs: PresentationSlideConfig[]) => {
      if (slideQueryHandled.current) {
        return;
      }
      slideQueryHandled.current = true;
      const slideId = new URLSearchParams(window.location.search).get(
        EDIT_SLIDE_QUERY_PARAM,
      );
      if (!slideId) {
        return;
      }
      const config = loadedConfigs.find(
        (candidate) => String(candidate.id) === slideId,
      );
      if (!config) {
        setError(`Slide template #${slideId} was not found for this event.`);
        return;
      }
      setPlaying(false);
      void openEditor(config);
      scrollToEditor();
    },
    [openEditor],
  );

  const loadPage = useCallback(async () => {
    setLoading(true);
    try {
      const response = await api.getPage({ pageName: 'Presentation' });
      const data = response.data as PresentationPageData;
      setConfigs(data.configs);
      setSlides(data.slides);
      setCurrentIndex(0);
      setError(null);
      openSlideFromQuery(data.configs);
    } catch (err) {
      console.error('Failed to load the presentation deck:', err);
      setError('Unable to load the presentation deck.');
    } finally {
      setLoading(false);
    }
  }, [openSlideFromQuery]);

  useEffect(() => {
    void loadPage();
  }, [loadPage]);

  const currentSlide = slides[currentIndex] ?? null;
  const slideSeconds =
    currentSlide?.time && currentSlide.time > 0
      ? currentSlide.time
      : DEFAULT_SLIDE_SECONDS;

  const currentCacheKey = currentSlide
    ? `${currentSlide.key}:${currentSlide.hash}`
    : null;
  const currentSlideHtml = currentCacheKey
    ? slideHtmlCache[currentCacheKey]
    : undefined;

  useEffect(() => {
    if (!currentSlide || !currentCacheKey || currentSlideHtml !== undefined) {
      return undefined;
    }
    let cancelled = false;
    void (async () => {
      try {
        const response = await api.getPage({
          pageName: 'Presentation',
          method: 'post',
          data: { action: 'slide-html', key: currentSlide.key },
        });
        const { slideHtml } = response.data as PresentationPageData;
        if (!cancelled && slideHtml) {
          setSlideHtmlCache((cache) => ({
            ...cache,
            [`${slideHtml.key}:${slideHtml.hash}`]: slideHtml.html,
            // Also under the hash the list reported, in case the slide
            // changed in between: shows the newer content instead of
            // refetching forever.
            [currentCacheKey]: slideHtml.html,
          }));
        }
      } catch (err) {
        console.error(`Failed to load slide ${currentSlide.key}:`, err);
        if (!cancelled) {
          setError(`Unable to render slide ${currentSlide.key}.`);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [currentSlide, currentCacheKey, currentSlideHtml]);

  useEffect(() => {
    if (!playing || slides.length < 2) {
      return undefined;
    }

    const timer = setTimeout(() => {
      setCurrentIndex((index) => (index + 1) % slides.length);
    }, slideSeconds * 1000);

    return () => clearTimeout(timer);
  }, [playing, slides.length, slideSeconds, currentIndex]);

  const goToPrevious = () => {
    setCurrentIndex((index) =>
      slides.length === 0 ? 0 : (index - 1 + slides.length) % slides.length,
    );
  };

  const goToNext = () => {
    setCurrentIndex((index) =>
      slides.length === 0 ? 0 : (index + 1) % slides.length,
    );
  };

  const handleConfigChange = (
    option: { value: string; label: string } | null,
  ) => {
    const config =
      configs.find((candidate) => String(candidate.id) === option?.value) ??
      null;
    void openEditor(config);
  };

  const handleEditCurrentSlide = () => {
    const parsed = currentSlide ? parseSlideKey(currentSlide.key) : null;
    const config = parsed
      ? configs.find((candidate) => candidate.id === parsed.configId)
      : undefined;
    if (!parsed || !config) {
      setError(`No template found for slide ${currentSlide?.key ?? ''}.`);
      return;
    }
    setPlaying(false);
    void openEditor(config, parsed.recordId);
    scrollToEditor();
  };

  const handlePreview = async () => {
    if (!activeConfig) {
      setError('Select a slide to edit first.');
      return;
    }

    setBusy(true);
    setError(null);
    setSuccess(null);

    try {
      const response = await api.getPage({
        pageName: 'Presentation',
        method: 'post',
        data: {
          action: 'preview',
          slideId: activeConfig.id,
          body: draftBody,
          projectId: selectedProjectId?.value,
        },
      });
      const data = response.data as PresentationPageData;
      setPreviewHtml(data.previewHtml ?? null);
    } catch (err) {
      console.error('Failed to render the slide preview:', err);
      setError('Unable to render this slide. Check the template for errors.');
    } finally {
      setBusy(false);
    }
  };

  const handleSave = async () => {
    if (!activeConfig) {
      setError('Select a slide to edit first.');
      return;
    }

    setBusy(true);
    setError(null);
    setSuccess(null);

    try {
      await api.recordAction({
        resourceId: PRESENTATION_SLIDE_RESOURCE_ID,
        actionName: 'edit',
        recordId: String(activeConfig.id),
        data: { body: draftBody },
      });
      setSuccess('Template saved.');
      setPreviewHtml(null);
      await loadPage();
    } catch (err) {
      console.error('Failed to save the slide template:', err);
      setError('Unable to save the template.');
    } finally {
      setBusy(false);
    }
  };

  const carouselLabel = useMemo(
    () => (slides.length === 0 ? '' : `${currentIndex + 1} / ${slides.length}`),
    [currentIndex, slides.length],
  );

  if (loading) {
    return (
      <Box padding="xl">
        <Text>Loading the presentation deck...</Text>
      </Box>
    );
  }

  return (
    <Box padding="xl">
      <H2>Presentation preview</H2>
      {error && (
        <Text color="error" mb="lg">
          {error}
        </Text>
      )}
      {success && (
        <Text color="success" mb="lg">
          {success}
        </Text>
      )}

      <Box bg="white" p="xl" boxShadow="card" mb="xl">
        <Box flex justifyContent="space-between" alignItems="center" mb="lg">
          <H3>Deck carousel</H3>
          <Button
            variant="outlined"
            size="sm"
            disabled={busy}
            onClick={loadPage}
          >
            Refresh deck
          </Button>
        </Box>

        {slides.length === 0 ? (
          <Text color="grey60">
            No slides configured yet. Add rows on the Presentation resource
            page.
          </Text>
        ) : (
          <Box>
            <Box
              style={{
                width: '100%',
                aspectRatio: '16 / 9',
                background: '#111',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                overflow: 'hidden',
              }}
              mb="md"
            >
              {currentSlide &&
                (currentSlideHtml !== undefined ? (
                  <ScaledHtmlFrame
                    key={currentCacheKey}
                    html={currentSlideHtml}
                    width={SLIDE_WIDTH}
                    height={SLIDE_HEIGHT}
                    title={currentSlide.key}
                  />
                ) : (
                  <Text color="white">Rendering {currentSlide.key}...</Text>
                ))}
            </Box>
            <Box
              flex
              justifyContent="space-between"
              alignItems="center"
              style={{ gap: '8px' }}
            >
              <Box flex style={{ gap: '8px' }}>
                <Button size="sm" onClick={goToPrevious}>
                  Previous
                </Button>
                <Button size="sm" onClick={() => setPlaying((value) => !value)}>
                  {playing ? 'Pause' : 'Play'}
                </Button>
                <Button size="sm" onClick={goToNext}>
                  Next
                </Button>
                <Button
                  size="sm"
                  variant="outlined"
                  disabled={busy || !currentSlide}
                  onClick={handleEditCurrentSlide}
                >
                  Edit this slide
                </Button>
              </Box>
              <Text color="grey60">{carouselLabel}</Text>
            </Box>
          </Box>
        )}
      </Box>

      <Box bg="white" p="xl" boxShadow="card" ref={editorRef}>
        <H3 mb="lg">Quick-edit a slide template</H3>

        <FormGroup mb="lg" style={{ maxWidth: '480px' }}>
          <Label>Slide</Label>
          <Select
            value={selectedConfig}
            options={configOptions}
            isClearable
            placeholder="Select a slide to edit"
            onChange={handleConfigChange}
          />
        </FormGroup>

        {activeConfig && (
          <>
            {needsProjectPicker && (
              <FormGroup mb="lg" style={{ maxWidth: '480px' }}>
                <Label>Preview with project</Label>
                <Select
                  value={selectedProjectId}
                  options={projectOptions.map((project) => ({
                    value: String(project.id),
                    label: project.name,
                  }))}
                  isClearable
                  isDisabled={projectOptions.length === 0}
                  placeholder="First visible project"
                  onChange={setSelectedProjectId}
                />
              </FormGroup>
            )}

            <FormGroup mb="lg" style={{ width: '100%' }}>
              <Label>Template (Handlebars + HTML)</Label>
              <TextArea
                rows={14}
                value={draftBody}
                onChange={(event: React.ChangeEvent<HTMLTextAreaElement>) =>
                  setDraftBody(event.target.value)
                }
                style={{
                  width: '100%',
                  fontFamily: 'monospace',
                  boxSizing: 'border-box',
                }}
              />
              <Text variant="sm" color="grey60" mt="sm">
                QR code to the event guide:{' '}
                <code>{'{{qrcode record.eventguideUrl size=260}}'}</code> (this
                project; <code>record.eventguideMapUrl</code> opens it on the
                map) or <code>{'{{qrcode eventguide.url}}'}</code> (the event).
                Options: <code>size</code>, <code>margin</code>,{' '}
                <code>dark</code>, <code>light</code>, <code>ecc</code>.
              </Text>
            </FormGroup>

            <Box flex style={{ gap: '8px' }} mb="lg">
              <Button
                variant="outlined"
                disabled={busy}
                onClick={handlePreview}
              >
                {busy ? 'Rendering...' : 'Preview'}
              </Button>
              <Button variant="contained" disabled={busy} onClick={handleSave}>
                {busy ? 'Saving...' : 'Save'}
              </Button>
            </Box>

            {previewHtml && (
              <Box>
                <Text fontWeight="bold" mb="sm">
                  Preview (not saved yet)
                </Text>
                <Box style={{ maxWidth: '960px', border: '1px solid #ddd' }}>
                  <ScaledHtmlFrame
                    html={previewHtml}
                    width={SLIDE_WIDTH}
                    height={SLIDE_HEIGHT}
                    title="Slide preview"
                  />
                </Box>
              </Box>
            )}
          </>
        )}
      </Box>
    </Box>
  );
};

export default Presentation;
