/**
 * The memories of a trip kept on the traveller's device (ADR 244): photos chosen from its gallery and notes, in the web app's own
 * storage (IndexedDB), never sent. Each photo is sorted under a day of the trip and, when it is, the nearest visit, from the date and
 * the place its file carries (EXIF), read here; the place itself is never kept.
 */
import type { Place } from '@web/lib/trip';

/** What sorting a photo needs of a visit: its day, its hours and its place. */
export type VisitAt = { id: string; day: string; time: string | null; duration?: number | null; place?: Place | null };

export type Memory = {
  id: string;
  tripId: string;
  kind: 'photo' | 'note';
  /** The day it is of (YYYY-MM-DD), and its time when the photo said it. */
  day: string;
  time: string | null;
  visitId: string | null;
  /** A note's words, or a photo's caption. */
  text: string;
  /** A photo's bytes, kept on the device. */
  photo?: Blob;
  createdAt: string;
};

/** What a photo's file says of where and when it was taken. */
export type Taken = { day: string | null; time: string | null; lat: number | null; lng: number | null };

const DB = 'akoste-memories';
const STORE = 'memories';
/** A note or a caption, at most (ADR 244). */
export const MEMORY_TEXT_MAX = 2000;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const asked = indexedDB.open(DB, 1);
    asked.onupgradeneeded = () => {
      const store = asked.result.createObjectStore(STORE, { keyPath: 'id' });
      store.createIndex('trip', 'tripId');
    };
    asked.onsuccess = () => resolve(asked.result);
    asked.onerror = () => reject(asked.error);
  });
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const asked = work(tx.objectStore(STORE));
    tx.oncomplete = () => (db.close(), resolve(asked.result));
    tx.onerror = () => (db.close(), reject(tx.error));
  });
}

/** The memories of a trip on this device, in the order of the trip: by day, then by time, a memory with no time last. */
export async function memoriesOf(tripId: string): Promise<Memory[]> {
  const all = await run<Memory[]>('readonly', store => store.index('trip').getAll(tripId));
  return all.sort(
    (a, b) =>
      a.day.localeCompare(b.day) ||
      (a.time ?? '99').localeCompare(b.time ?? '99') ||
      a.createdAt.localeCompare(b.createdAt),
  );
}

export const keepMemory = (memory: Memory) => run('readwrite', store => store.put(memory));
export const forgetMemory = (id: string) => run('readwrite', store => store.delete(id));

/**
 * Asks the browser to keep this site's storage rather than clear it when room runs short; whether it agreed. Safari on an iPhone may
 * still clear it after some weeks without a visit unless the app is on the home screen: the tab says so.
 */
export async function keepStorage(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}

const newId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

/** A photo chosen from the device, sorted under its day and the nearest visit, kept. */
export async function keepPhoto(
  tripId: string,
  file: File,
  visits: VisitAt[],
  now: { today: string; at: string },
): Promise<Memory> {
  const taken = await takenOf(file);
  const day = taken.day ?? (file.lastModified ? localDay(new Date(file.lastModified)) : now.today);
  const time = taken.time ?? null;
  const memory: Memory = {
    id: newId(),
    tripId,
    kind: 'photo',
    day,
    time,
    visitId: nearestVisit(visits, { day, time, lat: taken.lat, lng: taken.lng }),
    text: '',
    photo: file,
    createdAt: now.at,
  };
  await keepMemory(memory);
  return memory;
}

/** A note of a day and, if chosen, a visit, kept. */
export async function keepNote(
  tripId: string,
  note: { day: string; visitId: string | null; text: string },
  now: string,
): Promise<Memory> {
  const memory: Memory = {
    id: newId(),
    tripId,
    kind: 'note',
    day: note.day,
    time: null,
    visitId: note.visitId,
    text: note.text.slice(0, MEMORY_TEXT_MAX),
    createdAt: now,
  };
  await keepMemory(memory);
  return memory;
}

const localDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const minutes = (time: string | null) => {
  if (!time) return null;
  const [h, m] = time.split(':').map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? h! * 60 + m! : null;
};

/** The distance in metres between two points on the Earth. */
function metres(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

/** How near a photo must be to a visit's place to be of it, and how long before or after its hours. */
const NEAR_METRES = 1000;
const NEAR_MINUTES = 90;

/**
 * The visit a photo is of, among the visits of its day: the nearest by place within a kilometre when both have one; else the one
 * under way at its time, or the closest in time within an hour and a half; none otherwise.
 */
export function nearestVisit(
  visits: VisitAt[],
  at: { day: string; time: string | null; lat: number | null; lng: number | null },
): string | null {
  const ofDay = visits.filter(v => v.day === at.day);
  if (at.lat != null && at.lng != null) {
    const placed = ofDay
      .filter(v => v.place?.lat != null && v.place?.lng != null)
      .map(v => ({ v, d: metres({ lat: at.lat!, lng: at.lng! }, { lat: v.place!.lat!, lng: v.place!.lng! }) }))
      .filter(x => x.d <= NEAR_METRES)
      .sort((a, b) => a.d - b.d);
    if (placed.length) return placed[0]!.v.id;
  }
  const t = minutes(at.time);
  if (t == null) return null;
  const timed = ofDay
    .map(v => ({ v, start: minutes(v.time) }))
    .filter((x): x is { v: (typeof ofDay)[number]; start: number } => x.start != null)
    .map(x => {
      const end = x.start + (x.v.duration ?? 60);
      return { v: x.v, gap: t < x.start ? x.start - t : t > end ? t - end : 0 };
    })
    .filter(x => x.gap <= NEAR_MINUTES)
    .sort((a, b) => a.gap - b.gap);
  return timed[0]?.v.id ?? null;
}

/** When and where a photo was taken, as its EXIF says (a JPEG); nothing known for another file or one without EXIF. */
export async function takenOf(file: Blob): Promise<Taken> {
  const none: Taken = { day: null, time: null, lat: null, lng: null };
  try {
    // The EXIF of a JPEG is in its first segments: 256 KB is more than enough.
    const head = new DataView(await file.slice(0, 256 * 1024).arrayBuffer());
    return readExif(head) ?? none;
  } catch {
    return none;
  }
}

/** Reads a JPEG's APP1 Exif segment: the date it was taken (DateTimeOriginal, else DateTime) and its GPS point. */
export function readExif(view: DataView): Taken | null {
  if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return null;
  let at = 2;
  while (at + 4 <= view.byteLength) {
    const marker = view.getUint16(at);
    if ((marker & 0xff00) !== 0xff00) return null;
    const size = view.getUint16(at + 2);
    if (marker === 0xffe1 && at + 10 <= view.byteLength && view.getUint32(at + 4) === 0x45786966) {
      return readTiff(view, at + 10, Math.min(view.byteLength, at + 2 + size));
    }
    if (marker === 0xffda) return null;
    at += 2 + size;
  }
  return null;
}

function readTiff(view: DataView, start: number, end: number): Taken | null {
  const little = view.getUint16(start) === 0x4949;
  const u16 = (o: number) => view.getUint16(start + o, little);
  const u32 = (o: number) => view.getUint32(start + o, little);
  const inside = (o: number, n: number) => start + o >= start && start + o + n <= end;
  type Entry = { tag: number; type: number; count: number; value: number };
  const entries = (ifd: number): Entry[] => {
    if (!inside(ifd, 2)) return [];
    const n = u16(ifd);
    const list: Entry[] = [];
    for (let i = 0; i < n; i++) {
      const e = ifd + 2 + i * 12;
      if (!inside(e, 12)) break;
      list.push({ tag: u16(e), type: u16(e + 2), count: u32(e + 4), value: e + 8 });
    }
    return list;
  };
  const ascii = (e: Entry) => {
    const where = e.count > 4 ? u32(e.value) : e.value;
    if (!inside(where, e.count)) return '';
    let s = '';
    for (let i = 0; i < e.count; i++) {
      const c = view.getUint8(start + where + i);
      if (!c) break;
      s += String.fromCharCode(c);
    }
    return s;
  };
  const rationals = (e: Entry) => {
    const where = u32(e.value);
    const out: number[] = [];
    for (let i = 0; i < e.count; i++) {
      if (!inside(where + i * 8, 8)) return [];
      const d = u32(where + i * 8 + 4);
      out.push(d ? u32(where + i * 8) / d : 0);
    }
    return out;
  };
  const ifd0 = entries(u32(4));
  const find = (list: Entry[], tag: number) => list.find(e => e.tag === tag);
  const exifAt = find(ifd0, 0x8769);
  const gpsAt = find(ifd0, 0x8825);
  const exif = exifAt ? entries(u32(exifAt.value)) : [];
  const stamp = find(exif, 0x9003) ?? find(ifd0, 0x0132);
  const taken: Taken = { day: null, time: null, lat: null, lng: null };
  const when = stamp ? /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2})/.exec(ascii(stamp)) : null;
  if (when && when[1] !== '0000') {
    taken.day = `${when[1]}-${when[2]}-${when[3]}`;
    taken.time = `${when[4]}:${when[5]}`;
  }
  if (gpsAt) {
    const gps = entries(u32(gpsAt.value));
    const latRef = find(gps, 1);
    const lat = find(gps, 2);
    const lngRef = find(gps, 3);
    const lng = find(gps, 4);
    const deg = (e?: Entry) => {
      const [d = NaN, m = 0, s = 0] = e ? rationals(e) : [];
      return d + m / 60 + s / 3600;
    };
    const la = deg(lat);
    const lo = deg(lng);
    if (Number.isFinite(la) && Number.isFinite(lo) && (la || lo)) {
      taken.lat = latRef && ascii(latRef) === 'S' ? -la : la;
      taken.lng = lngRef && ascii(lngRef) === 'W' ? -lo : lo;
    }
  }
  return taken;
}
