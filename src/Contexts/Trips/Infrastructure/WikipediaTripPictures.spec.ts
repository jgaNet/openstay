import { names, plain, wordsOf, WikipediaTripPictures } from './WikipediaTripPictures';

/** The pictures of the places proposed (ADR 190): an article near the place whose title names it, its image, and its credit. */
describe('WikipediaTripPictures', () => {
  it('tells whether an article names a place, whatever its case and accents', () => {
    expect(wordsOf('COL DE PEYRESOURDE')).toEqual(['col', 'peyresourde']);
    expect(names('Col de Peyresourde', 'COL DE PEYRESOURDE')).toBe(true);
    expect(names('Lac d’Oô', 'LAC D OO')).toBe(true);
    expect(names('Château de Pau (musée)', 'Musée national du château de Pau')).toBe(true);
    expect(names('Loudenvielle', 'Lac de Génos-Loudenvielle')).toBe(false);
    expect(names('Loudenvielle', 'Balnéa')).toBe(false);
    expect(names('Église Saint-Pierre', 'Le Bistrot du Col')).toBe(false);
    expect(names('Col', 'Col de Peyresourde')).toBe(false);
  });

  it('reads the credit as text', () => {
    expect(plain('<a href="//commons.wikimedia.org/wiki/User:Jean">Jean &amp; Marie</a>')).toBe('Jean & Marie');
    expect(plain('')).toBeNull();
    expect(plain(undefined)).toBeNull();
  });

  const pages = (lat: string) =>
    lat.startsWith('42.8')
      ? [
          {
            title: 'Loudenvielle',
            thumbnail: { source: 'https://upload.wikimedia.org/village.jpg' },
            pageimage: 'Village.jpg',
          },
          {
            title: 'Col de Peyresourde',
            thumbnail: { source: 'https://upload.wikimedia.org/col.jpg' },
            pageimage: 'Col_de_Peyresourde.jpg',
          },
        ]
      : [{ title: 'Le Bistrot', thumbnail: { source: 'http://elsewhere.example/b.jpg' }, pageimage: 'B.jpg' }];

  function encyclopedia() {
    const asked: URL[] = [];
    const fetcher = (async (input: URL | string) => {
      const url = new URL(String(input));
      asked.push(url);
      const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200 });
      if (url.searchParams.get('generator') === 'geosearch')
        return json({ query: { pages: pages(url.searchParams.get('ggscoord')!) } });
      return json({
        query: {
          normalized: [{ from: 'File:Col_de_Peyresourde.jpg', to: 'Fichier:Col de Peyresourde.jpg' }],
          pages: [
            {
              title: 'Fichier:Col de Peyresourde.jpg',
              imageinfo: [
                {
                  descriptionurl: 'https://commons.wikimedia.org/wiki/File:Col_de_Peyresourde.jpg',
                  extmetadata: {
                    Artist: { value: '<span>Pyrénées <b>Photo</b></span>' },
                    LicenseShortName: { value: 'CC BY-SA 4.0' },
                  },
                },
              ],
            },
          ],
        },
      });
    }) as typeof fetch;
    return { asked, fetcher };
  }

  it('finds the image of the article that names the place, credits it, and remembers it', async () => {
    const { asked, fetcher } = encyclopedia();
    const pictures = new WikipediaTripPictures('https://{lang}.wikipedia.test/w/api.php', fetcher);
    const wanted = [
      { id: 'col', title: 'Col de Peyresourde', lat: 42.81, lng: 0.45 },
      { id: 'bistrot', title: 'Le Bistrot', lat: 43.1, lng: 0.4 },
    ];
    const found = await pictures.picturesOf(wanted, 'fr');
    expect([...found.entries()]).toEqual([
      [
        'col',
        {
          url: 'https://upload.wikimedia.org/col.jpg',
          page: 'https://commons.wikimedia.org/wiki/File:Col_de_Peyresourde.jpg',
          author: 'Pyrénées Photo',
          licence: 'CC BY-SA 4.0',
        },
      ],
    ]);
    expect(asked[0].host).toBe('fr.wikipedia.test');
    expect(asked[0].searchParams.get('ggsradius')).toBe('1500');
    expect(asked.at(-1)!.searchParams.get('titles')).toBe('File:Col_de_Peyresourde.jpg');
    // Asked again, nothing is fetched: the image, and the place with none, are remembered.
    const before = asked.length;
    expect((await pictures.picturesOf(wanted, 'fr')).get('col')?.licence).toBe('CC BY-SA 4.0');
    expect(asked.length).toBe(before);
  });

  it('answers no picture when the encyclopedia fails or is too slow', async () => {
    const failing = (async () => new Response('no', { status: 503 })) as unknown as typeof fetch;
    expect(
      (
        await new WikipediaTripPictures('https://x/{lang}', failing).picturesOf(
          [{ id: 'a', title: 'A', lat: 1, lng: 1 }],
          'fr',
        )
      ).size,
    ).toBe(0);
    const slow = ((_: unknown, init: RequestInit) =>
      new Promise((_resolve, reject) =>
        init.signal!.addEventListener('abort', () => reject(new Error('aborted'))),
      )) as unknown as typeof fetch;
    expect(
      (
        await new WikipediaTripPictures('https://x/{lang}', slow, 20).picturesOf(
          [{ id: 'a', title: 'A', lat: 1, lng: 1 }],
          'en',
        )
      ).size,
    ).toBe(0);
  });
});
