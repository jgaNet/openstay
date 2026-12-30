import { IResult, Result } from '@Architecture/Domain';

import {
  INarrationVoice,
  NarrationSaid,
  NarrationVoiceAbsent,
  NarrationVoiceUnavailable,
} from '@Contexts/Trips/Application/Ports/INarrationVoice';

/** The errors of a connection that never reached a voice: its name unknown, nobody listening, the way refused. */
const UNREACHED = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'EHOSTUNREACH', 'ENETUNREACH']);

/** How long a narration may take to be said: a long step, on a voice that is busy with another. */
const TIMEOUT_MS = 180_000;

/**
 * The server's own voice (ADR 240), answered by its deployable inside the cluster (`voice/`, Kokoro): `POST <url>/narrations` with the
 * text and its language answers the MP3, and how long it lasts in `x-narration-seconds`. A voice that cannot be reached, or answers
 * 503 (not ready: its model still loading), is NarrationVoiceAbsent, which counts no attempt; any other refusal, a silence or an
 * answer that cannot be read is NarrationVoiceUnavailable: one attempt, asked again later.
 */
export class HttpNarrationVoice implements INarrationVoice {
  readonly configured = true;
  readonly #url: string;

  constructor(
    url: string,
    private readonly http: typeof fetch = fetch,
    private readonly timeoutMs: number = TIMEOUT_MS,
  ) {
    this.#url = url.replace(/\/+$/, '');
  }

  async say(text: string, language: string): Promise<IResult<NarrationSaid>> {
    try {
      const response = await this.http(`${this.#url}/narrations`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'audio/mpeg' },
        body: JSON.stringify({ text, language }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        if (response.status === 503) return Result.fail(new NarrationVoiceAbsent('the voice is not ready'));
        return Result.fail(new NarrationVoiceUnavailable(`the voice answered ${response.status}`));
      }
      const seconds = Number(response.headers.get('x-narration-seconds'));
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (!Number.isFinite(seconds) || seconds <= 0 || bytes.length === 0)
        return Result.fail(new NarrationVoiceUnavailable('the voice answered no sound it described'));
      return Result.ok({ bytes, seconds: Math.round(seconds * 10) / 10 });
    } catch (error) {
      const code = (error as { cause?: { code?: string } })?.cause?.code;
      if (code && UNREACHED.has(code))
        return Result.fail(new NarrationVoiceAbsent(`the voice cannot be reached (${code})`));
      return Result.fail(new NarrationVoiceUnavailable(error instanceof Error ? error.message : 'no answer'));
    }
  }
}
