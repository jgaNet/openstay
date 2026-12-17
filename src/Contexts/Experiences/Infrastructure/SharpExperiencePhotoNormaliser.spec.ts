import sharp from 'sharp';

import { SharpExperiencePhotoNormaliser } from './SharpExperiencePhotoNormaliser';

/**
 * The photos as sharp normalises them (feature import-listing-photos, ADR 132), on real images made here: a photo taken sideways
 * with its position comes out upright and with no metadata; a photo with neither is kept byte for byte; a file that says it is a
 * photo and does not decode, or whose size is past the limits, is refused by name before its pixels are decoded.
 */
const normaliser = new SharpExperiencePhotoNormaliser();
const colour = { r: 200, g: 120, b: 40 };
const canvas = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: colour } });
const bytes = (buffer: Buffer) => new Uint8Array(buffer);

describe('SharpExperiencePhotoNormaliser', () => {
  it('turns a sideways JPEG upright and strips its EXIF, its GPS position included', async () => {
    const sideways = await canvas(40, 20)
      .jpeg()
      .withMetadata({ orientation: 6 })
      .withExifMerge({
        IFD0: { Make: 'Phone' },
        IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '46/1 9/1 0/1', GPSLongitudeRef: 'W', GPSLongitude: '1/1 9/1 0/1' },
      })
      .toBuffer();
    const before = await sharp(sideways).metadata();
    expect([before.orientation, Boolean(before.exif)]).toEqual([6, true]);
    // The GPS IFD pointer (tag 0x8825), big- or little-endian: the position is in the file sent.
    const gps = (exif: Buffer) => exif.includes(Buffer.from([0x88, 0x25])) || exif.includes(Buffer.from([0x25, 0x88]));
    expect(gps(before.exif!)).toBe(true);

    const normalised = await normaliser.normalise({ type: 'image/jpeg', bytes: bytes(sideways) });
    expect(normalised.isSuccess()).toBe(true);
    expect(normalised.data).toMatchObject({ type: 'image/jpeg', width: 20, height: 40 });
    const after = await sharp(Buffer.from(normalised.data!.bytes)).metadata();
    expect([after.format, after.width, after.height]).toEqual(['jpeg', 20, 40]);
    expect(after.exif).toBeUndefined();
    expect(after.orientation).toBeUndefined();
  });

  it('keeps a PNG and a WebP with no metadata byte for byte: nothing is compressed again', async () => {
    for (const [type, image] of [
      ['image/png', await canvas(30, 10).png().toBuffer()],
      ['image/webp', await canvas(30, 10).webp().toBuffer()],
    ] as const) {
      const normalised = await normaliser.normalise({ type, bytes: bytes(image) });
      expect(normalised.data).toMatchObject({ type, width: 30, height: 10 });
      expect(Buffer.from(normalised.data!.bytes).equals(image)).toBe(true);
    }
  });

  it('refuses a JPEG cut short, and bytes that only start like one, as InvalidPhotoContent', async () => {
    const whole = await canvas(200, 200).jpeg().toBuffer();
    const cut = await normaliser.normalise({ type: 'image/jpeg', bytes: bytes(whole.subarray(0, whole.length / 2)) });
    expect(cut.error?.type).toBe('InvalidPhotoContent');
    const forged = await normaliser.normalise({
      type: 'image/jpeg',
      bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]),
    });
    expect(forged.error?.type).toBe('InvalidPhotoContent');
  });

  it('refuses an image past 12,000 pixels a side as InvalidPhotoDimensions, from its header', async () => {
    const wide = await canvas(12_001, 2).png().toBuffer();
    const refused = await normaliser.normalise({ type: 'image/png', bytes: bytes(wide) });
    expect(refused.error?.type).toBe('InvalidPhotoDimensions');
    expect(refused.error?.context).toEqual({ width: 12_001, height: 2 });
  });
});
