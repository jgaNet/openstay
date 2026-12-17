import { IResult, Result } from '@Architecture/Domain';

import { IExperiencePhotoFiles } from '@Contexts/Experiences/Application/Ports/IExperiencePhotoFiles';
import { PhotoStoreUnavailable } from '@Contexts/Experiences/Application/PhotoExceptions';

/**
 * The object store in memory, for the handlers' specs: it keeps the bytes under their key, serves them at `https://photos.test/<key>`,
 * remembers what was removed, and refuses every put once told the store is down (`PhotoStoreUnavailable`).
 */
export class InMemoryExperiencePhotoFiles implements IExperiencePhotoFiles {
  readonly kept = new Map<string, { type: string; bytes: Uint8Array }>();
  readonly removed: string[] = [];
  down = false;

  async put(key: string, file: { type: string; bytes: Uint8Array }): Promise<IResult<{ url: string }>> {
    if (this.down) return Result.fail(new PhotoStoreUnavailable('the store is down'));
    this.kept.set(key, { type: file.type, bytes: file.bytes });
    return Result.ok({ url: `https://photos.test/${key}` });
  }

  async remove(key: string): Promise<IResult<undefined>> {
    this.kept.delete(key);
    this.removed.push(key);
    return Result.ok();
  }
}
