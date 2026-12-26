import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, dirname, relative, resolve } from 'node:path';
import { messagePage } from '@Bootstrap/OAuth/interactionPages';

/**
 * The site's typefaces are its own (web/static/fonts): a visit asks nothing of another host for them. Every page that links a
 * font sheet links web/static/fonts/fonts.css by a path that resolves from where the page is, every file that sheet names is
 * there, and nothing asks Google Fonts; the sign-in pages the API serves take the same sheet from the site.
 */

const ROOT = process.cwd();
const SITE = join(ROOT, 'web', 'static');
const SHEET = join(SITE, 'fonts', 'fonts.css');

function pages(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return pages(path);
    return name.endsWith('.html') ? [path] : [];
  });
}

describe('the typefaces', () => {
  it.each(pages(SITE).map(path => [relative(ROOT, path)]))('%s asks no other host for its fonts', file => {
    const html = readFileSync(join(ROOT, file), 'utf8');
    expect(html).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
    const link = /<link rel="stylesheet" href="([^"]*fonts\/fonts\.css)"/.exec(html);
    if (link) expect(resolve(dirname(join(ROOT, file)), link[1])).toBe(SHEET);
  });

  it('names only files that are there', () => {
    const files = [...readFileSync(SHEET, 'utf8').matchAll(/url\('([^']+)'\)/g)].map(m => m[1]);
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) expect(existsSync(join(SITE, 'fonts', file))).toBe(true);
  });

  it('carries the licence of the typefaces it serves', () => {
    const licence = readFileSync(join(SITE, 'fonts', 'OFL.txt'), 'utf8');
    for (const project of ['Fraunces', 'Inter', 'Barlow']) expect(licence).toContain(`The ${project} Project Authors`);
  });

  it('gives the sign-in pages the site’s sheet, and asks Google nothing', () => {
    const html = messagePage('fr', 'expired', 'https://akoste.exostic.com/');
    expect(html).toContain('<link rel="stylesheet" href="https://akoste.exostic.com/fonts/fonts.css">');
    expect(html).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
    expect(messagePage('fr', 'expired')).not.toContain('fonts.css');
  });
});
