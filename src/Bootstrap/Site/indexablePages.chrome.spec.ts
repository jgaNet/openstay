import { readFileSync } from 'node:fs';

import { citiesPage, dressed, siteChrome } from './indexablePages';

// An indexable page carries the site's own header and footer (ADR 180), read from the site's listing page: written once, by
// nav/nav.mjs, with every address written again from where the generated page sits.
const fr = siteChrome(readFileSync('web/static/listing/index.html', 'utf8'), '/listing/');
const en = siteChrome(readFileSync('web/static/en/listing/index.html', 'utf8'), '/en/listing/');

describe('The navigation of the indexable pages (ADR 180)', () => {
  it('replaces the page’s own bar with the site’s header, and ends it with the site’s footer', () => {
    const page = dressed(citiesPage([{ city: 'Marseille', count: 2 }], 'fr'), fr, '/villes/');
    expect(page).not.toContain('class="small"');
    expect(page.match(/<header class="bar"/g)).toHaveLength(1);
    expect(page).toContain('<script src="../nav.js" data-space="traveller"></script>');
    expect(page).toContain('<header class="bar" data-root="../">');
    expect(page.indexOf('</main>')).toBeLessThan(page.indexOf('<footer class="site-foot">'));
    expect(page).toContain('href="../nav.css"');
  });

  it('writes every address again from the page, and sends the other language to the page’s own', () => {
    const page = dressed(citiesPage([], 'en'), en, '/en/cities/');
    expect(page).toContain('href="../../en/search/"');
    expect(page).toContain('href="../../en/connect/"');
    expect(page).toContain('href="../../en/#host"');
    expect(page).toContain('id="other-lang" href="../../villes/"');
    expect(page).not.toContain('aria-current="page"');
    expect(page).not.toMatch(/ href="\.\.\/(?!\.\.\/)/);
  });

  it('refuses a page of the site that carries no navigation', () => {
    expect(() => siteChrome('<html></html>', '/x/')).toThrow('carries no navigation');
  });
});
