import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { BRAND_MARK, TOKENS } from './interactionStyles';

/** The site's declarations of a `:root` block, by name: the light one first, then the dark one. */
function rootBlocks(css: string): Record<string, string>[] {
  return [...css.matchAll(/:root(?::not\(\[data-theme='light'\]\))?\s*\{([^}]*)\}/g)].map(([, body]) =>
    Object.fromEntries([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()])),
  );
}

describe("The authorization server's pages look like the site's sign-in (ADR 137)", () => {
  const site = (path: string) => readFileSync(join(process.cwd(), 'web', 'static', path), 'utf8');

  it("uses the site's colours, light and dark", () => {
    const [light, dark] = rootBlocks(site('home.css'));
    for (const [name, value] of Object.entries(TOKENS.light)) expect([name, light[name]]).toEqual([name, value]);
    for (const [name, value] of Object.entries(TOKENS.dark)) expect([name, dark[name]]).toEqual([name, value]);
  });

  it("draws the site's mark", () => {
    expect(site('login/index.html')).toContain(BRAND_MARK);
  });
});
