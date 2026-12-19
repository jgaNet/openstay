/**
 * DATAtourisme's CSV files as data.gouv.fr publishes them (ADR 189): UTF-8, comma-separated, a field in double quotes when it holds
 * a comma, a quote or a line break, a quote doubled within it. Read as it comes, a row at a time, so that a file of hundreds of
 * megabytes is never held whole.
 */
export class CsvReader {
  private row: string[] = [];
  private field = '';
  private quoted = false;
  private quote = false;

  constructor(private readonly each: (row: string[]) => void) {}

  push(text: string): void {
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (this.quoted) {
        if (this.quote) {
          this.quote = false;
          if (c === '"') {
            this.field += '"';
            continue;
          }
          this.quoted = false;
        } else if (c === '"') {
          this.quote = true;
          continue;
        } else {
          this.field += c;
          continue;
        }
      }
      if (c === '"' && this.field === '') this.quoted = true;
      else if (c === ',') this.endField();
      else if (c === '\n') this.endRow();
      else if (c !== '\r') this.field += c;
    }
  }

  end(): void {
    if (this.quote) {
      this.quote = false;
      this.quoted = false;
    }
    if (this.field !== '' || this.row.length) this.endRow();
  }

  private endField(): void {
    this.row.push(this.field);
    this.field = '';
  }

  private endRow(): void {
    this.endField();
    const row = this.row;
    this.row = [];
    if (row.length > 1 || row[0] !== '') this.each(row);
  }
}

/** A row of DATAtourisme's CSV, by the names of its columns (the first row), whichever of them a file has. */
export const columnsOf =
  (header: string[]) =>
  (row: string[]) =>
  (name: string): string =>
    row[header.indexOf(name)] ?? '';

/** A place or an event of the CSV, as Akoste keeps it: what is needed to propose it, and nothing else. */
export interface TourismRecord {
  id: string;
  title: string;
  classes: string[];
  lat: number;
  lng: number;
  city: string | null;
  summary: string | null;
  url: string | null;
  publisher: string | null;
  periods: { from: string; to: string }[];
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The summary of a description: its first 400 characters, cut at a word. */
const summaryOf = (text: string): string | null => {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return null;
  if (clean.length <= 400) return clean;
  const cut = clean.slice(0, 400);
  return `${cut.slice(0, cut.lastIndexOf(' ') > 300 ? cut.lastIndexOf(' ') : 400)}…`;
};

/**
 * A row of the CSV read as a record, or null when it is not one to keep: one with no title, no point, or none of the classes wanted.
 * Its classes are the names of its categories (`…/core#Museum` is Museum); its page the first http(s) address of its contacts
 * (`#https://a<>https://b`); its city the commune of `postcode#commune`; its periods `start<->end` separated by `|`, a period that
 * ends before it starts read as its first day.
 */
export function recordOf(
  field: (name: string) => string,
  wanted: (classes: string[]) => boolean,
): TourismRecord | null {
  const title = field('Nom_du_POI').trim();
  const lat = Number(field('Latitude'));
  const lng = Number(field('Longitude'));
  if (!title || !field('Latitude') || !field('Longitude') || !Number.isFinite(lat) || !Number.isFinite(lng))
    return null;
  const classes = field('Categories_de_POI')
    .split('|')
    .map(each => each.trim().replace(/^.*[#/:]/, ''))
    .filter(Boolean);
  if (!wanted(classes)) return null;
  const uri = field('URI_ID_du_POI').trim();
  const id = uri.replace(/\/$/, '').split('/').pop() || `${lat},${lng},${title}`;
  const url =
    field('Contacts_du_POI')
      .split(/<>|#/)
      .map(each => each.trim())
      .find(each => /^https?:\/\/\S+$/i.test(each)) ?? null;
  const commune = field('Code_postal_et_commune').split('#')[1]?.trim();
  const periods = field('Periodes_regroupees')
    .split('|')
    .map(each => each.split('<->').map(day => day.trim()))
    .filter(([from, to]) => DAY.test(from ?? '') && DAY.test(to ?? ''))
    .map(([from, to]) => ({ from, to: to < from ? from : to }));
  return {
    id,
    title,
    classes,
    lat,
    lng,
    city: commune || null,
    summary: summaryOf(field('Description')),
    url,
    publisher: field('Createur_de_la_donnee').trim() || null,
    periods,
  };
}
