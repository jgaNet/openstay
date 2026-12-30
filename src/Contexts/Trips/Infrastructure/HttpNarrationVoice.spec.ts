import { HttpNarrationVoice } from './HttpNarrationVoice';

/** The server's voice as Trips asks it (ADR 240): its deployable answered by a fake fetch, never the network. */
describe('HttpNarrationVoice', () => {
  it('asks the deployable to say the text in its language, and answers the MP3 and how long it lasts', async () => {
    const asked: { url: string; body: unknown }[] = [];
    const voice = new HttpNarrationVoice('http://voice.test/', (async (url: string, init: RequestInit) => {
      asked.push({ url, body: JSON.parse(String(init.body)) });
      return new Response(new Uint8Array([1, 2, 3]), { headers: { 'x-narration-seconds': '12.345' } });
    }) as never);
    const said = await voice.say('Le donjon. Levez les yeux.', 'fr');
    expect(asked).toEqual([
      { url: 'http://voice.test/narrations', body: { text: 'Le donjon. Levez les yeux.', language: 'fr' } },
    ]);
    expect(said.isSuccess() && said.data).toEqual({ bytes: new Uint8Array([1, 2, 3]), seconds: 12.3 });
  });

  it('is unavailable when the deployable refuses, answers no sound, or does not answer', async () => {
    const answers = [
      async () => new Response('broken', { status: 500 }),
      async () => new Response(new Uint8Array([1]), { headers: {} }),
      async () => {
        throw new Error('connect ECONNREFUSED');
      },
    ];
    for (const answer of answers) {
      const said = await new HttpNarrationVoice('http://voice.test', answer as never).say('Bonjour.', 'fr');
      expect(said.isFailure() && said.error.type).toBe('NarrationVoiceUnavailable');
    }
  });

  it('is absent, which counts no attempt, when no voice can be reached or it is not ready yet', async () => {
    const unreached = Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } });
    const answers = [
      async () => {
        throw unreached;
      },
      async () => new Response('loading', { status: 503 }),
    ];
    for (const answer of answers) {
      const said = await new HttpNarrationVoice('http://voice.test', answer as never).say('Bonjour.', 'fr');
      expect(said.isFailure() && said.error.type).toBe('NarrationVoiceAbsent');
    }
  });
});
