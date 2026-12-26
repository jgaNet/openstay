import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';

import { Resvg } from '@resvg/resvg-js';

/** The welcome stamp as the passport draws it: the account it is for (its tilt), its words, its day, written for its locale. */
export interface WelcomeStamp {
  accountId: string;
  words: string;
  day: string;
  locale: string;
}

/** What draws the welcome stamp as a PNG for the welcome email: null when it cannot be drawn, and the email draws it in HTML. */
export type StampImage = (stamp: WelcomeStamp) => Promise<Buffer | null>;

interface Drawn {
  svg: unknown;
  tilt: number;
}
interface InkStamp {
  welcomeStamp(stamp: { key: string; words: string; day: string; locale: string }): Drawn;
  markup(node: unknown): string;
}

/** The passport's ink (`web/static/passport.css`, `.stamp.ink-welcome`, in light): the stamp is the same one, in the same ink. */
const INK = '#7a5600';
/** Twice the size the email shows it at, so that it stays sharp on a dense screen. */
const WIDTH = 360;

/**
 * The type the stamp is drawn in: Inter (the site's text) and DejaVu Sans (the signs Inter lacks, ✦), as Debian installs
 * them (`fonts-inter`, `fonts-dejavu-core`, which the image installs) and no other, so that a sign Inter lacks never brings a
 * serif face into the stamp. Where they are not, the stamp cannot be drawn as the passport draws it, and the email draws it in
 * HTML.
 */
const FONTS: [string, RegExp][] = [
  ['/usr/share/fonts/opentype/inter', /^Inter-[A-Za-z]*\.otf$/],
  ['/usr/share/fonts/truetype/dejavu', /^DejaVuSans(-Bold)?\.ttf$/],
];
const fontFiles = (): string[] =>
  FONTS.flatMap(([dir, name]) =>
    existsSync(dir)
      ? readdirSync(dir)
          .filter(file => name.test(file))
          .map(file => join(dir, file))
      : [],
  );

let loaded: InkStamp | null = null;

/**
 * The passport's own drawing (`web/static/ink-stamp.js`, ADR 145), run where there is no page: the file the site and the MCP views
 * use, read from the server's directory as the views are (the image copies it), so the email's stamp is never a second
 * drawing. It runs in a context of its own, which holds nothing but what the drawing needs.
 */
function inkStamp(root: string): InkStamp {
  if (!loaded) {
    const context: { AkosteInkStamp?: InkStamp } = {};
    runInNewContext(readFileSync(join(root, 'web/static/ink-stamp.js'), 'utf8'), context);
    if (!context.AkosteInkStamp) throw new Error('web/static/ink-stamp.js did not define AkosteInkStamp');
    loaded = context.AkosteInkStamp;
  }
  return loaded;
}

/**
 * The welcome stamp drawn by the passport's drawing, in the passport's ink and tilt, as an SVG document: the ink the page gives
 * by its classes given here (the stamp in `currentColor`, the date in white on its band), in the stamp's type (`FONTS`).
 */
export function welcomeStampSvg({ accountId, words, day, locale }: WelcomeStamp, root = process.cwd()): string {
  const ink = inkStamp(root);
  const drawn = ink.welcomeStamp({ key: accountId, words, day, locale });
  const svg = ink.markup(drawn.svg);
  const open = svg.indexOf('>') + 1;
  return (
    svg.slice(0, open).replace('<svg ', `<svg width="160" height="160" color="${INK}" `) +
    `<style>text{font-family:Inter,'DejaVu Sans',sans-serif}.on-ink{fill:#ffffff}</style>` +
    `<g transform="rotate(${drawn.tilt} 80 80)">${svg.slice(open, -'</svg>'.length)}</g></svg>`
  );
}

/** The welcome stamp as a PNG, drawn by resvg (which follows the words along their arcs) in the stamp's type; null without it. */
export const welcomeStampPng: StampImage = async stamp => {
  try {
    const files = fontFiles();
    if (!files.some(file => file.includes('/Inter-')) || !files.some(file => file.includes('/DejaVuSans'))) return null;
    const rendered = new Resvg(welcomeStampSvg(stamp), {
      fitTo: { mode: 'width', value: WIDTH },
      font: { loadSystemFonts: false, fontFiles: files, defaultFontFamily: 'Inter', sansSerifFamily: 'DejaVu Sans' },
    }).render();
    return Buffer.from(rendered.asPng());
  } catch {
    return null;
  }
};
