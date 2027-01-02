// A JPEG that says when and where it was taken (an APP1 Exif segment: DateTimeOriginal and a GPS point), as a phone's photo does,
// for the memories kept on the device (ADR 244). The image itself is a small square drawn by sharp.
import sharp from 'sharp';

const ascii = s => [...Buffer.from(`${s}\0`, 'latin1')];

/** The Exif segment (APP1) of a photo taken at `when` ('YYYY:MM:DD HH:MM:SS') at `lat`, `lng`; big-endian TIFF. */
export function exifSegment({ when, lat, lng }) {
  const tiff = [];
  const u16 = n => [(n >> 8) & 255, n & 255];
  const u32 = n => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const entry = (tag, type, count, value) => [...u16(tag), ...u16(type), ...u32(count), ...value];
  const inline = bytes => [...bytes, 0, 0, 0, 0].slice(0, 4);
  const dms = v => {
    const a = Math.abs(v);
    const d = Math.floor(a);
    const m = Math.floor((a - d) * 60);
    const s = Math.round(((a - d) * 60 - m) * 60 * 1000);
    return [...u32(d), ...u32(1), ...u32(m), ...u32(1), ...u32(s), ...u32(1000)];
  };
  // Layout: header (8), IFD0 (2 + 2×12 + 4 = 30) at 8, Exif IFD (2 + 12 + 4 = 18) at 38, GPS IFD (2 + 4×12 + 4 = 54) at 56,
  // then the date (20) at 110, the latitude (24) at 130, the longitude (24) at 154.
  const exifAt = 38;
  const gpsAt = 56;
  const dateAt = 110;
  const latAt = 130;
  const lngAt = 154;
  tiff.push(0x4d, 0x4d, ...u16(42), ...u32(8));
  tiff.push(...u16(2), ...entry(0x8769, 4, 1, u32(exifAt)), ...entry(0x8825, 4, 1, u32(gpsAt)), ...u32(0));
  tiff.push(...u16(1), ...entry(0x9003, 2, 20, u32(dateAt)), ...u32(0));
  tiff.push(
    ...u16(4),
    ...entry(1, 2, 2, inline(ascii(lat < 0 ? 'S' : 'N'))),
    ...entry(2, 5, 3, u32(latAt)),
    ...entry(3, 2, 2, inline(ascii(lng < 0 ? 'W' : 'E'))),
    ...entry(4, 5, 3, u32(lngAt)),
    ...u32(0),
  );
  tiff.push(...ascii(when), ...dms(lat), ...dms(lng));
  const body = [...Buffer.from('Exif\0\0', 'latin1'), ...tiff];
  return Buffer.from([0xff, 0xe1, ...u16(body.length + 2), ...body]);
}

/** A small JPEG carrying that Exif segment just after its start. */
export async function jpegWithExif(taken, colour = { r: 15, g: 118, b: 110 }) {
  const plain = await sharp({ create: { width: 64, height: 64, channels: 3, background: colour } })
    .jpeg()
    .toBuffer();
  return Buffer.concat([plain.subarray(0, 2), exifSegment(taken), plain.subarray(2)]);
}
