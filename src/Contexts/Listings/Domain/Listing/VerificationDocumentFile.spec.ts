import { VerificationDocumentFile } from './VerificationDocumentFile';

const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);

describe('VerificationDocumentFile (feature 106)', () => {
  it('reads the type from the first bytes, whatever the name says', () => {
    expect(VerificationDocumentFile.create('a.pdf', PDF).data).toMatchObject({ type: 'application/pdf', size: 6 });
    expect(VerificationDocumentFile.create('a.pdf', JPEG).data).toMatchObject({ type: 'image/jpeg', size: 5 });
    expect(VerificationDocumentFile.create('a.jpg', PNG).data).toMatchObject({ type: 'image/png', size: 9 });
  });

  it('refuses another type, an empty file, one over 5 MB, and a name outside 1 to 200 characters', () => {
    expect(VerificationDocumentFile.create('a.txt', new TextEncoder().encode('hello')).error?.type).toBe(
      'UnsupportedVerificationDocumentType',
    );
    expect(VerificationDocumentFile.create('a.pdf', new Uint8Array(0)).error?.type).toBe(
      'InvalidVerificationDocumentSize',
    );
    const huge = new Uint8Array(VerificationDocumentFile.MAX_BYTES + 1);
    huge.set(PDF);
    expect(VerificationDocumentFile.create('a.pdf', huge).error?.type).toBe('InvalidVerificationDocumentSize');
    expect(VerificationDocumentFile.create('', PDF).error?.type).toBe('InvalidVerificationDocumentName');
    expect(VerificationDocumentFile.create('x'.repeat(201), PDF).error?.type).toBe('InvalidVerificationDocumentName');
    expect(VerificationDocumentFile.create(42, PDF).error?.type).toBe('InvalidVerificationDocumentName');
    expect(VerificationDocumentFile.create('x'.repeat(200), PDF).isSuccess()).toBe(true);
  });

  it('knows its types', () => {
    expect(VerificationDocumentFile.isType('image/png')).toBe(true);
    expect(VerificationDocumentFile.isType('text/plain')).toBe(false);
  });
});
