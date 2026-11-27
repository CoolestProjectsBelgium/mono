import { BadRequestException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { AuthGuard } from '@nestjs/passport';
import { CertificateController } from './certificate.controller';
import { CertificateService } from './certificate.service';

describe('CertificateController', () => {
  let controller: CertificateController;
  const certificateService = {
    listParticipantStatus: vi.fn(),
    previewCertificateDraft: vi.fn(),
    getCertificatePrintHtml: vi.fn(),
    listCertificateAssets: vi.fn(),
    uploadCertificateAsset: vi.fn(),
    deleteCertificateAsset: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [CertificateController],
      providers: [
        { provide: CertificateService, useValue: certificateService },
      ],
    })
      .overrideGuard(AuthGuard('mandatory-admin-cookie'))
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<CertificateController>(CertificateController);
  });

  it('lists participant status for the logged-in event', async () => {
    const statuses = [{ userId: 1, projectId: 1 }];
    certificateService.listParticipantStatus.mockResolvedValue(statuses);

    const result = await controller.listStatus({
      user: { adminUser: { eventId: 6 } },
    });

    expect(certificateService.listParticipantStatus).toHaveBeenCalledWith(6);
    expect(result).toEqual(statuses);
  });

  it('rejects listStatus when no event is selected', () => {
    expect(() => controller.listStatus({ user: {} })).toThrow(
      BadRequestException,
    );
  });

  it('returns the preview document as HTML', async () => {
    certificateService.previewCertificateDraft.mockResolvedValue(
      '<html>preview</html>',
    );

    const result = await controller.previewDraft(
      { user: { adminUser: { eventId: 6 } } },
      { projectId: 1, userId: 2, bodyHtml: '<p>x</p>', text: 'x' },
    );

    expect(certificateService.previewCertificateDraft).toHaveBeenCalledWith(6, {
      projectId: 1,
      userId: 2,
      bodyHtml: '<p>x</p>',
      text: 'x',
    });
    expect(result).toEqual({ html: '<html>preview</html>' });
  });

  const htmlResponse = () => {
    const res = {
      setHeader: vi.fn(),
      type: vi.fn(),
      send: vi.fn(),
    };
    res.type.mockReturnValue(res);
    return res;
  };

  it("serves one participant's print page under a script-free CSP", async () => {
    certificateService.getCertificatePrintHtml.mockResolvedValue(
      '<html>1</html>',
    );
    const res = htmlResponse();

    await controller.printCertificate(
      { user: { adminUser: { eventId: 6 } } },
      1,
      2,
      res as never,
    );

    expect(certificateService.getCertificatePrintHtml).toHaveBeenCalledWith(6, {
      projectId: 1,
      userId: 2,
    });
    expect(res.type).toHaveBeenCalledWith('html');
    expect(res.send).toHaveBeenCalledWith('<html>1</html>');
    const csp = res.setHeader.mock.calls.find(
      ([name]) => name === 'Content-Security-Policy',
    )?.[1] as string;
    expect(csp).toContain("default-src 'none'");
    expect(csp).not.toContain('script-src');
  });

  it('passes the optional project and language filters to the batch print page', async () => {
    certificateService.getCertificatePrintHtml.mockResolvedValue(
      '<html>n</html>',
    );

    await controller.printCertificates(
      { user: { adminUser: { eventId: 6 } } },
      htmlResponse() as never,
      '4',
      'nl',
    );
    expect(certificateService.getCertificatePrintHtml).toHaveBeenLastCalledWith(
      6,
      { projectId: 4, language: 'nl' },
    );

    await controller.printCertificates(
      { user: { adminUser: { eventId: 6 } } },
      htmlResponse() as never,
    );
    expect(certificateService.getCertificatePrintHtml).toHaveBeenLastCalledWith(
      6,
      { projectId: undefined, language: undefined },
    );
  });

  it('rejects a malformed projectId on the batch print page', async () => {
    await expect(
      controller.printCertificates(
        { user: { adminUser: { eventId: 6 } } },
        htmlResponse() as never,
        'abc',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(certificateService.getCertificatePrintHtml).not.toHaveBeenCalled();
  });

  it('lists certificate assets for the logged-in event', async () => {
    const overview = {
      assets: [{ filename: 'logo.png', uploadedAt: '2026-01-01' }],
    };
    certificateService.listCertificateAssets.mockResolvedValue(overview);

    const result = await controller.listAssets({
      user: { adminUser: { eventId: 6 } },
    });

    expect(certificateService.listCertificateAssets).toHaveBeenCalledWith(6);
    expect(result).toEqual(overview);
  });
});
