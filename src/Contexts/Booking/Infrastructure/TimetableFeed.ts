import { inflateRawSync } from 'node:zlib';

/**
 * The files of a timetable feed (GTFS), read from its zip (ADR 177): each named file's text, the others left out. A zip that cannot be
 * read throws: the feed is corrupted, which whoever loads it answers as unavailable.
 */
export function filesOfZip(zip: Uint8Array, wanted: readonly string[]): Map<string, string> {
  const bytes = Buffer.from(zip.buffer, zip.byteOffset, zip.byteLength);
  const end = endOfCentralDirectory(bytes);
  const count = bytes.readUInt16LE(end + 10);
  let at = bytes.readUInt32LE(end + 16);
  const files = new Map<string, string>();
  for (let i = 0; i < count; i++) {
    if (bytes.readUInt32LE(at) !== 0x02014b50) throw new Error('Not a zip: a central directory entry is missing');
    const method = bytes.readUInt16LE(at + 10);
    const size = bytes.readUInt32LE(at + 20);
    const nameLength = bytes.readUInt16LE(at + 28);
    const extraLength = bytes.readUInt16LE(at + 30);
    const commentLength = bytes.readUInt16LE(at + 32);
    const local = bytes.readUInt32LE(at + 42);
    const name = bytes.toString('utf8', at + 46, at + 46 + nameLength).replace(/^.*\//, '');
    at += 46 + nameLength + extraLength + commentLength;
    if (!wanted.includes(name)) continue;
    if (bytes.readUInt32LE(local) !== 0x04034b50) throw new Error(`Not a zip: ${name} has no local header`);
    const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
    const data = bytes.subarray(start, start + size);
    if (method !== 0 && method !== 8) throw new Error(`${name} is compressed in a way this reader does not read`);
    files.set(name, (method === 8 ? inflateRawSync(data) : data).toString('utf8').replace(/^\uFEFF/, ''));
  }
  return files;
}

function endOfCentralDirectory(bytes: Buffer): number {
  for (let at = bytes.length - 22; at >= Math.max(0, bytes.length - 65_557); at--)
    if (bytes.readUInt32LE(at) === 0x06054b50) return at;
  throw new Error('Not a zip: no end of central directory');
}

/** The rows of a CSV file as records by its header's names; a quoted field may hold commas and doubled quotes. */
export function rowsOf(text: string, each: (field: (name: string) => string) => void): void {
  const lines = text.split(/\r?\n/);
  const header = splitLine(lines[0] ?? '');
  const index = new Map(header.map((name, i) => [name.trim(), i]));
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (line === '') continue;
    const fields = splitLine(line);
    each(name => {
      const at = index.get(name);
      return at === undefined ? '' : (fields[at] ?? '');
    });
  }
}

function splitLine(line: string): string[] {
  if (!line.includes('"')) return line.split(',');
  const fields: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      fields.push(field);
      field = '';
    } else field += c;
  }
  fields.push(field);
  return fields;
}
