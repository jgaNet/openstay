import { IResult, Result } from '@Architecture/Domain';

import { INarrationSounds } from '@Contexts/Trips/Application/Ports/INarrationSounds';
import { NarrationVoiceUnavailable } from '@Contexts/Trips/Application/Ports/INarrationVoice';

/** An object store as the composition root holds one: what keeps a file under a key and removes it (the photos' store, ADR 108). */
export interface ObjectStore {
  put(key: string, file: { type: string; bytes: Uint8Array }): Promise<IResult<{ url: string }>>;
  remove(key: string): Promise<IResult<undefined>>;
}

/** A guide's sounds kept in the store the photos are kept in (ADR 240), as MP3 files read at its public address. */
export class StoredNarrationSounds implements INarrationSounds {
  constructor(private readonly store: ObjectStore) {}

  keepSound(file: string, bytes: Uint8Array): Promise<IResult<{ url: string }>> {
    return this.store.put(file, { type: 'audio/mpeg', bytes });
  }

  dropSound(file: string): Promise<IResult<undefined>> {
    return this.store.remove(file);
  }
}

/** No store: nothing is kept, and a file to remove was never there. */
export class NoNarrationSounds implements INarrationSounds {
  async keepSound(): Promise<IResult<{ url: string }>> {
    return Result.fail(new NarrationVoiceUnavailable('no store is configured for the sounds'));
  }

  async dropSound(): Promise<IResult<undefined>> {
    return Result.ok(undefined);
  }
}
