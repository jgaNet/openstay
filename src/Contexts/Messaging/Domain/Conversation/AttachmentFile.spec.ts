import { AttachmentFile } from './AttachmentFile';

const pdf = new TextEncoder().encode('%PDF-1.7\n%rest of the file');
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);

describe('AttachmentFile', () => {
  it('reads the type from the first bytes, never from the name', () => {
    expect(AttachmentFile.create('plan.pdf', png).data?.type).toBe('image/png');
    expect(AttachmentFile.create('scan.png', pdf).data?.type).toBe('application/pdf');
    expect(AttachmentFile.create('id.jpg', jpeg).data?.type).toBe('image/jpeg');
  });

  it('refuses any other bytes, whatever the name', () => {
    expect(AttachmentFile.create('id.pdf', new TextEncoder().encode('hello')).isFailure()).toBe(true);
    expect(AttachmentFile.create('id.pdf', new Uint8Array([0x89, 0x50, 0x4e, 0x47])).isFailure()).toBe(true);
  });

  it('is 1 byte to 5 MB', () => {
    expect(AttachmentFile.create('a', new Uint8Array(0)).isFailure()).toBe(true);
    const oneByte = new Uint8Array([0xff, 0xd8, 0xff]);
    expect(AttachmentFile.create('a', oneByte).data?.size).toBe(3);
    const largest = new Uint8Array(5_242_880);
    largest.set([0xff, 0xd8, 0xff]);
    expect(AttachmentFile.create('a', largest).data?.size).toBe(5_242_880);
    const larger = new Uint8Array(5_242_881);
    larger.set([0xff, 0xd8, 0xff]);
    expect(AttachmentFile.create('a', larger).isFailure()).toBe(true);
  });

  it('names a file with 1 to 200 characters', () => {
    expect(AttachmentFile.create('', jpeg).isFailure()).toBe(true);
    expect(AttachmentFile.create('n'.repeat(200), jpeg).isSuccess()).toBe(true);
    expect(AttachmentFile.create('n'.repeat(201), jpeg).isFailure()).toBe(true);
    expect(AttachmentFile.create(12, jpeg).isFailure()).toBe(true);
  });
});
