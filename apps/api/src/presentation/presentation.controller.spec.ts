import { PresentationController } from './presentation.controller';
import { PresentationService } from './presentation.service';

describe('PresentationController', () => {
  let controller: PresentationController;
  const presentationService = {
    listSlides: vi.fn(),
    getSlideHtml: vi.fn(),
    getSlideMeta: vi.fn(),
    recordCheckin: vi.fn(),
    getAllowedResolutions: vi.fn(),
  };

  function fakeResponse() {
    const res = {
      status: vi.fn(),
      setHeader: vi.fn(),
      type: vi.fn(),
      send: vi.fn(),
      end: vi.fn(),
    };
    res.status.mockReturnValue(res);
    res.type.mockReturnValue(res);
    return res;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    controller = new PresentationController(
      presentationService as unknown as PresentationService,
    );
  });

  it('delegates the list route to the service with the current event', async () => {
    const list = { slides: [], hash: 'abc' };
    presentationService.listSlides.mockResolvedValue(list);

    const result = await controller.listSlides({ currentEvent: 1 } as never);

    expect(presentationService.listSlides).toHaveBeenCalledWith(1, undefined);
    expect(result).toBe(list);
  });

  it('passes a requested resolution through to the service', async () => {
    presentationService.listSlides.mockResolvedValue({
      slides: [],
      hash: 'abc',
    });

    await controller.listSlides({ currentEvent: 1 } as never, '1280x720');

    expect(presentationService.listSlides).toHaveBeenCalledWith(1, '1280x720');
  });

  describe('getAllowedResolutions', () => {
    it('returns the service list plus the default key', () => {
      presentationService.getAllowedResolutions.mockReturnValue([
        { key: '1280x720', width: 1280, height: 720 },
        { key: '1920x1080', width: 1920, height: 1080 },
      ]);

      const result = controller.getAllowedResolutions();

      expect(result).toEqual({
        resolutions: [
          { key: '1280x720', width: 1280, height: 720 },
          { key: '1920x1080', width: 1920, height: 1080 },
        ],
        default: '1920x1080',
      });
    });
  });

  describe('heartbeat', () => {
    it('records a check-in for the authenticated account and its IP', async () => {
      await controller.heartbeat({
        user: { id: 7 },
        ip: '203.0.113.5',
      } as never);

      expect(presentationService.recordCheckin).toHaveBeenCalledWith(
        7,
        '203.0.113.5',
        '',
      );
    });

    it('passes the device name from the body', async () => {
      await controller.heartbeat(
        { user: { id: 7 }, ip: '203.0.113.5' } as never,
        { deviceName: 'display' },
      );

      expect(presentationService.recordCheckin).toHaveBeenCalledWith(
        7,
        '203.0.113.5',
        'display',
      );
    });

    it('falls back to an empty string when the request has no IP', async () => {
      await controller.heartbeat({
        user: { id: 7 },
        ip: undefined,
      } as never);

      expect(presentationService.recordCheckin).toHaveBeenCalledWith(7, '', '');
    });
  });

  describe('getSlideHtml', () => {
    it('sends the slide HTML with its ETag under a script-free CSP', async () => {
      presentationService.getSlideHtml.mockResolvedValue({
        html: '<html>slide</html>',
        hash: 'abc123',
      });
      const res = fakeResponse();

      await controller.getSlideHtml(
        { currentEvent: 1 } as never,
        'slide-1',
        { headers: {} } as never,
        res as never,
        '1280x720',
      );

      expect(presentationService.getSlideHtml).toHaveBeenCalledWith(
        1,
        'slide-1',
        '1280x720',
      );
      expect(res.setHeader).toHaveBeenCalledWith('ETag', '"abc123"');
      expect(res.setHeader).toHaveBeenCalledWith('Cache-Control', 'no-cache');
      expect(res.setHeader).toHaveBeenCalledWith(
        'Content-Security-Policy',
        expect.stringContaining("default-src 'none'"),
      );
      expect(res.type).toHaveBeenCalledWith('html');
      expect(res.send).toHaveBeenCalledWith('<html>slide</html>');
      expect(res.status).not.toHaveBeenCalled();
    });

    it('answers 304 without a body when If-None-Match already matches', async () => {
      presentationService.getSlideHtml.mockResolvedValue({
        html: '<html>slide</html>',
        hash: 'abc123',
      });
      const res = fakeResponse();

      await controller.getSlideHtml(
        { currentEvent: 1 } as never,
        'slide-1',
        { headers: { 'if-none-match': '"abc123"' } } as never,
        res as never,
      );

      expect(res.status).toHaveBeenCalledWith(304);
      expect(res.end).toHaveBeenCalled();
      expect(res.send).not.toHaveBeenCalled();
    });
  });

  describe('getSlideMeta (HEAD)', () => {
    it('sets the ETag without building the slide HTML', async () => {
      presentationService.getSlideMeta.mockResolvedValue({ hash: 'abc123' });
      const res = fakeResponse();

      await controller.getSlideMeta(
        { currentEvent: 1 } as never,
        'slide-1',
        res as never,
        '1280x720',
      );

      expect(presentationService.getSlideMeta).toHaveBeenCalledWith(
        1,
        'slide-1',
        '1280x720',
      );
      expect(presentationService.getSlideHtml).not.toHaveBeenCalled();
      expect(res.setHeader).toHaveBeenCalledWith('ETag', '"abc123"');
    });
  });
});
