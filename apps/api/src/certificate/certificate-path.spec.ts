import * as path from 'node:path';
import {
  getCertificateAssetsDir,
  resolveCertificateAssetFilePath,
  sanitizeCertificateAssetFilename,
} from './certificate-path';

describe('certificate paths', () => {
  const previousRoot = process.env.UPLOAD_ROOT;
  beforeEach(() => {
    process.env.UPLOAD_ROOT = '/data/uploads';
  });
  afterAll(() => {
    if (previousRoot === undefined) delete process.env.UPLOAD_ROOT;
    else process.env.UPLOAD_ROOT = previousRoot;
  });

  it('accepts image assets but not pdfs or traversal', () => {
    expect(sanitizeCertificateAssetFilename('logo.svg')).toBe('logo.svg');
    expect(sanitizeCertificateAssetFilename('bg.webp')).toBe('bg.webp');
    expect(sanitizeCertificateAssetFilename('cert.pdf')).toBeNull();
    expect(resolveCertificateAssetFilePath(5, '../logo.svg')).toBeNull();
    expect(resolveCertificateAssetFilePath(5, 'a\\logo.svg')).toBeNull();
  });

  it('scopes files to the event directory under UPLOAD_ROOT', () => {
    expect(getCertificateAssetsDir(5)).toBe(
      path.join('/data/uploads', 'certificates', '5', 'assets'),
    );
    expect(resolveCertificateAssetFilePath(5, 'logo.svg')).toBe(
      path.join('/data/uploads', 'certificates', '5', 'assets', 'logo.svg'),
    );
  });
});
