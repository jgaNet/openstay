import { Exception, IResult } from '@Architecture/Domain';

/** A narration said aloud (ADR 240): the sound, as an MP3, and how long it lasts. */
export interface NarrationSaid {
  bytes: Uint8Array;
  seconds: number;
}

/**
 * The voice that tells a guide's narrations (ADR 240), in Trips' words: say this text in this language. The server's own voice answers
 * it from its deployable; a server where none is configured has none, and its guides are told by the device's voice. The voice proposes
 * a sound, and the guide keeps it (DOMAIN-NON-DETERMINISM).
 */
export interface INarrationVoice {
  /** Whether this server has a voice: none, and nothing is ever asked of it. */
  readonly configured: boolean;
  /** The text said in the language (fr, en, fr-FR…), as the player says it; NarrationVoiceUnavailable when it does not answer. */
  say(text: string, language: string): Promise<IResult<NarrationSaid>>;
}

/** The voice did not say the narration (it is stopped, slow or answered what cannot be read): the sweep asks again later. */
export class NarrationVoiceUnavailable extends Exception {
  constructor(reason: string) {
    super({
      service: 'Trips',
      type: 'NarrationVoiceUnavailable',
      message: 'The voice did not say the narration; it is asked again later',
      context: { reason },
    });
  }
}
