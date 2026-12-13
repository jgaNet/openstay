import sharp from 'sharp';

import { welcomeStampPng, welcomeStampSvg } from './WelcomeStampImage';

const stamp = { accountId: 'acc-1', words: 'Bienvenue', day: '11 déc. 2026', locale: 'fr-FR' };

describe('The welcome stamp of the welcome email (ADR 145)', () => {
  it('is the passport’s own drawing: its star, its words on their arcs, its day on the band, in the passport’s ink and tilt', () => {
    const svg = welcomeStampSvg(stamp);

    expect(svg).toMatch(/^<svg width="160" height="160" color="#0b6b5f" xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
    expect(svg).toContain('aria-label="Bienvenue, Port Ouvert, 11 déc. 2026"');
    expect(svg).toContain('<polygon');
    expect(svg).toContain('startOffset="50%">BIENVENUE</textPath>');
    expect(svg).toContain('✦ PORT OUVERT ✦</textPath>');
    expect(svg).toContain('class="on-ink"');
    expect(svg).toContain('>11 DÉC. 2026</text>');
    expect(svg).toMatch(/<g transform="rotate\(-?\d+ 80 80\)">/);
    // The same account is always stamped the same way (each drawing numbers its own arcs).
    const unnumbered = (drawn: string) => drawn.replace(/ink-stamp-\d+/g, 'ink-stamp');
    expect(unnumbered(welcomeStampSvg(stamp))).toBe(unnumbered(svg));
  });

  it('writes what the account wrote as words, never as markup', () => {
    expect(welcomeStampSvg({ ...stamp, words: '<b>"Hi"</b> & co' })).toContain(
      '&lt;B&gt;&quot;HI&quot;&lt;/B&gt; &amp; CO',
    );
  });

  it('is drawn as a PNG twice the size the email shows it at', async () => {
    const png = await welcomeStampPng(stamp);

    expect(png).not.toBeNull();
    expect(await sharp(png!).metadata()).toMatchObject({ format: 'png', width: 360, height: 360 });
  });
});
