import { IResult, Result } from '@Architecture/Domain';

import {
  INarrationVoice,
  NarrationSaid,
  NarrationVoiceUnavailable,
} from '@Contexts/Trips/Application/Ports/INarrationVoice';

/** A server with no voice configured (ADR 240): nothing is asked of it, and its guides are told by the device's voice. */
export class NoNarrationVoice implements INarrationVoice {
  readonly configured = false;

  async say(): Promise<IResult<NarrationSaid>> {
    return Result.fail(new NarrationVoiceUnavailable('no voice is configured on this server'));
  }
}
