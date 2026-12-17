import { createHash } from 'node:crypto';

import { Id, IResult, Result } from '@Architecture/Domain';

import { Experience } from '@Contexts/Experiences/Domain/Experience/Experience';
import { MAX_EXPERIENCE_PHOTOS } from '@Contexts/Experiences/Domain/Experience/ExperiencePhoto';
import { TooManyPhotos } from '@Contexts/Experiences/Domain/Experience/ExperiencePhotoExceptions';
import { ExperiencePhotoFile } from '@Contexts/Experiences/Domain/Experience/ExperiencePhotoFile';
import { ExperienceActor } from '@Contexts/Experiences/Domain/Experience/Organiser';
import { IExperiencePhotoFiles } from '@Contexts/Experiences/Application/Ports/IExperiencePhotoFiles';
import {
  IExperiencePhotoNormaliser,
  NormalisedExperiencePhoto,
} from '@Contexts/Experiences/Application/Ports/IExperiencePhotoNormaliser';

/** A file read for an experience: the file as it is kept, its bytes once normalised, and their hash. */
export interface ReadPhoto {
  file: ExperiencePhotoFile;
  photo: NormalisedExperiencePhoto;
  sha256: string;
}

/**
 * What every way in does with the bytes before the experience decides (the experience-catalog storm: the same file rules as a listing's,
 * normalised and stripped of metadata): the file is checked by the domain (its name, its size, its type read from the bytes), decoded,
 * turned upright and stripped of its metadata, checked again as it is kept, and hashed.
 */
export async function readPhoto(
  name: unknown,
  bytes: Uint8Array,
  normaliser: IExperiencePhotoNormaliser,
): Promise<IResult<ReadPhoto>> {
  const checked = ExperiencePhotoFile.create(name, bytes);
  if (checked.isFailure()) return checked;
  const normalised = await normaliser.normalise({ type: checked.data.type, bytes });
  if (normalised.isFailure()) return normalised;
  const kept = ExperiencePhotoFile.create(checked.data.name, normalised.data.bytes);
  if (kept.isFailure()) return kept;
  const sha256 = createHash('sha256').update(normalised.data.bytes).digest('hex');
  return Result.ok({ file: kept.data, photo: normalised.data, sha256 });
}

/**
 * Whether `by` may add a photo to the experience now, asked before a byte is fetched or kept: its organiser side only, and while it has
 * room (`TooManyPhotos`).
 */
export function roomForOne(experience: Experience, by: ExperienceActor): IResult<undefined> {
  const room = experience.photoRoomFor(by);
  if (room.isFailure()) return room;
  return room.data > 0 ? Result.ok() : Result.fail(new TooManyPhotos(MAX_EXPERIENCE_PHOTOS));
}

/** The key a new object of the experience is kept under: the experiences' own prefix in the bucket, and an unguessable name. */
export const photoKeyOf = (experienceId: string): string => `experiences/${experienceId}/${Id.generate().value}`;

/** The bytes read put in the store under a new key of the experience's: where the object is, or the store's refusal. */
export async function keepPhoto(
  experienceId: string,
  read: ReadPhoto,
  files: IExperiencePhotoFiles,
): Promise<IResult<{ key: string; url: string }>> {
  const key = photoKeyOf(experienceId);
  const put = await files.put(key, { type: read.photo.type, bytes: read.photo.bytes });
  if (put.isFailure()) return put;
  return Result.ok({ key, url: put.data.url });
}

/** An experience that refused the photo once its bytes were in the store: the object is removed again, and the refusal passed on. */
export async function removeOnRefusal<T>(
  refusal: IResult<T>,
  object: { key: string },
  files: IExperiencePhotoFiles,
): Promise<IResult<T>> {
  if (refusal.isFailure()) await files.remove(object.key);
  return refusal;
}
