import { IResult, Result } from '@Architecture/Domain';
import { GuardedFetch, GuardedFetchOptions } from '@Architecture/Infrastructure/Http/GuardedFetch';

import { IExperiencePhotoFetcher } from '@Contexts/Experiences/Application/Ports/IExperiencePhotoFetcher';
import { PhotoUnreachable, PhotoUrlNotAllowed } from '@Contexts/Experiences/Application/PhotoExceptions';
import { InvalidPhotoSize } from '@Contexts/Experiences/Domain/Experience/ExperiencePhotoExceptions';

/** The most bytes a photo is read to: 10 MB, a photo's limit; a body past it is stopped, not read to the end. */
const MAX_BYTES = 10_485_760;

/**
 * What an address holds for an experience's photo, fetched as a listing photo's is (the experience-catalog storm, ADR 108), through the
 * building blocks' guarded fetch (ADR 157): https only, a public host checked before connecting and at the connection, every redirect
 * checked again, a deadline of a few seconds, ten megabytes at most. Its refusals are said in Experiences' words: an address it may not
 * fetch is `PhotoUrlNotAllowed`, one that gave nothing `PhotoUnreachable`, a body past the limit `InvalidPhotoSize`; their reason names
 * nothing behind the address. The type is not read here: the experience reads it from the bytes. The name is the address's last path
 * segment.
 */
export class HttpExperiencePhotoFetcher implements IExperiencePhotoFetcher {
  readonly #guarded: GuardedFetch;
  readonly #maxBytes: number;

  constructor(options: GuardedFetchOptions = {}) {
    this.#maxBytes = options.maxBytes ?? MAX_BYTES;
    this.#guarded = new GuardedFetch({ ...options, maxBytes: this.#maxBytes });
  }

  async fetch(address: string): Promise<IResult<{ bytes: Uint8Array; name: string }>> {
    const answered = await this.#guarded.get(address);
    if ('refused' in answered) {
      if (answered.refused === 'notAllowed') return Result.fail(new PhotoUrlNotAllowed(address, answered.reason));
      if (answered.refused === 'tooLarge') return Result.fail(new InvalidPhotoSize(this.#maxBytes + 1));
      return Result.fail(new PhotoUnreachable(address, answered.reason));
    }
    return Result.ok({ bytes: answered.bytes, name: nameOf(answered.url) });
  }
}

/** The last segment of the path, decoded, or `photo` when the path has none. */
function nameOf(url: URL): string {
  const last = url.pathname.split('/').filter(Boolean).pop();
  if (!last) return 'photo';
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}
