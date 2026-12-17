import { ExperiencePhotoFile } from './ExperiencePhotoFile';

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x10, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50]);
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]);
// An ISO base media file whose brand is HEIC: `ftypheic` after the four bytes of the box length.
const HEIC = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63]);

describe('ExperiencePhotoFile (the experience-catalog storm, as a listing’s)', () => {
  it('reads the type from the first bytes, whatever the name says', () => {
    expect(ExperiencePhotoFile.create('a.jpg', JPEG).data).toMatchObject({ type: 'image/jpeg', size: 5 });
    expect(ExperiencePhotoFile.create('a.pdf', PNG).data).toMatchObject({ name: 'a.pdf', type: 'image/png', size: 9 });
    expect(ExperiencePhotoFile.create('a.webp', WEBP).data).toMatchObject({ type: 'image/webp', size: 14 });
  });

  it('refuses a HEIC, a PDF, a RIFF that is not a WebP, an empty file, one over 10 MB, and a name outside 1 to 200 characters', () => {
    expect(ExperiencePhotoFile.create('a.heic', HEIC).error?.type).toBe('UnsupportedPhotoType');
    expect(ExperiencePhotoFile.create('a.pdf', PDF).error?.type).toBe('UnsupportedPhotoType');
    expect(
      ExperiencePhotoFile.create(
        'a.wav',
        WEBP.map((b, i) => (i === 8 ? 0x57 : i === 9 ? 0x41 : b)),
      ).error?.type,
    ).toBe('UnsupportedPhotoType');
    expect(ExperiencePhotoFile.create('a.jpg', new Uint8Array(0)).error?.type).toBe('InvalidPhotoSize');
    const huge = new Uint8Array(ExperiencePhotoFile.MAX_BYTES + 1);
    huge.set(JPEG);
    expect(ExperiencePhotoFile.create('a.jpg', huge).error?.type).toBe('InvalidPhotoSize');
    const largest = new Uint8Array(ExperiencePhotoFile.MAX_BYTES);
    largest.set(JPEG);
    expect(ExperiencePhotoFile.create('a.jpg', largest).isSuccess()).toBe(true);
    expect(ExperiencePhotoFile.create('', JPEG).error?.type).toBe('InvalidPhotoName');
    expect(ExperiencePhotoFile.create('x'.repeat(201), JPEG).error?.type).toBe('InvalidPhotoName');
    expect(ExperiencePhotoFile.create(42, JPEG).error?.type).toBe('InvalidPhotoName');
    expect(ExperiencePhotoFile.create('x'.repeat(200), JPEG).isSuccess()).toBe(true);
  });

  it('holds a photo to 12,000 pixels a side and 50 million pixels, read from its header (InvalidPhotoDimensions)', () => {
    expect(ExperiencePhotoFile.dimensionsAllowed(4000, 3000).isSuccess()).toBe(true);
    expect(ExperiencePhotoFile.dimensionsAllowed(12_000, 4000).isSuccess()).toBe(true);
    expect(ExperiencePhotoFile.dimensionsAllowed(12_001, 10).error?.type).toBe('InvalidPhotoDimensions');
    expect(ExperiencePhotoFile.dimensionsAllowed(10_000, 6000).error?.type).toBe('InvalidPhotoDimensions');
    expect(ExperiencePhotoFile.dimensionsAllowed(0, 10).error?.type).toBe('InvalidPhotoDimensions');
  });

  it('knows its types', () => {
    expect(ExperiencePhotoFile.isType('image/webp')).toBe(true);
    expect(ExperiencePhotoFile.isType('application/pdf')).toBe(false);
  });
});
