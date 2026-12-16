import { Id, IResult, NotFoundException, Result } from '@Architecture/Domain';
import { ListingCaller } from '@SharedKernel/Domain';

import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';
import { ListingPhoto } from '@Contexts/Listings/Domain/Listing/ListingPhoto';
import { ListingPhotoFile } from '@Contexts/Listings/Domain/Listing/ListingPhotoFile';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { IListingPhotoFiles } from '@Contexts/Listings/Application/Ports/IListingPhotoFiles';
import { IPhotoNormaliser } from '@Contexts/Listings/Application/Ports/IPhotoNormaliser';
import { callerOf } from '@Contexts/Listings/Application/ListingCallers';

/** A photo as a command answers it, and as the read model shows it: what it is and where it is read, never its key nor its bytes. */
export type ListingPhotoAnswer = Pick<ListingPhoto, 'id' | 'url' | 'type' | 'size' | 'addedAt'>;

export const photoAnswer = ({ id, url, type, size, addedAt }: ListingPhoto): ListingPhotoAnswer => ({
  id,
  url,
  type,
  size,
  addedAt,
});

/**
 * A photo as it is kept, whoever sends it and however (ADR 157): the file checked by the domain first (its name, its size, its type
 * read from the bytes), then decoded, turned upright and written again in its own type with no metadata — no EXIF, no GPS position,
 * no XMP — by the normaliser, and the file checked again on the bytes that are kept. No way in keeps the bytes as they were sent.
 */
export async function normalisedPhoto(
  name: unknown,
  bytes: Uint8Array,
  normaliser: IPhotoNormaliser,
): Promise<IResult<{ file: ListingPhotoFile; bytes: Uint8Array }>> {
  const sent = ListingPhotoFile.create(name, bytes);
  if (sent.isFailure()) return sent;
  const normalised = await normaliser.normalise({ type: sent.data.type, bytes });
  if (normalised.isFailure()) return normalised;
  const kept = ListingPhotoFile.create(sent.data.name, normalised.data.bytes);
  if (kept.isFailure()) return kept;
  return Result.ok({ file: kept.data, bytes: normalised.data.bytes });
}

/**
 * The listing a photo is added to, with who acts on it, once it is known that they may add one (feature listing-photos): the host
 * or a manager of its organisation, on a listing that is not archived — decided before a byte is fetched or decoded. The room left
 * is the photos it still takes.
 */
export async function listingTakingPhotos(
  listingId: string,
  by: Id,
  ports: { listings: IListingRepository; collaborators: ICollaborators },
): Promise<IResult<{ listing: Listing; caller: ListingCaller; room: number }>> {
  const listing = await ports.listings.findById(listingId);
  if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));
  const caller = await callerOf(listing.organisationId, by, ports.collaborators);
  const room = listing.photoRoomFor(caller);
  if (room.isFailure()) return room;
  return Result.ok({ listing, caller, room: room.data });
}

/** The bytes kept in the object store under a key of the listing's with an unguessable name, inside the command's transaction. */
export async function keepPhoto(
  listing: Listing,
  photo: { file: ListingPhotoFile; bytes: Uint8Array },
  files: IListingPhotoFiles,
): Promise<IResult<{ key: string; url: string }>> {
  const key = `listings/${listing._id.value}/${Id.generate().value}`;
  const kept = await files.put(key, { type: photo.file.type, bytes: photo.bytes });
  if (kept.isFailure()) return kept;
  return Result.ok({ key, url: kept.data.url });
}

/**
 * What the site's way in shares with the others before the listing decides (feature listing-photos): the file is checked by the domain
 * first, the listing is loaded with who acts on it and whether they may add a photo, the photo is normalised (`normalisedPhoto`), and
 * the bytes kept go to the object store — inside the command's transaction, so that a store that refuses records nothing. The handler
 * then asks the listing to take the photo at the store's public address, and removes the object again should the listing refuse
 * (the twenty-first photo, a race): `removeOnRefusal` is that step.
 */
export async function preparePhoto(
  { listingId, name, bytes }: { listingId: string; name: unknown; bytes: Uint8Array },
  by: Id,
  ports: {
    listings: IListingRepository;
    collaborators: ICollaborators;
    files: IListingPhotoFiles;
    normaliser: IPhotoNormaliser;
  },
): Promise<
  IResult<{ listing: Listing; caller: ListingCaller; file: ListingPhotoFile; object: { key: string; url: string } }>
> {
  const sent = ListingPhotoFile.create(name, bytes);
  if (sent.isFailure()) return sent;

  const taking = await listingTakingPhotos(listingId, by, ports);
  if (taking.isFailure()) return taking;
  const { listing, caller } = taking.data;

  const photo = await normalisedPhoto(name, bytes, ports.normaliser);
  if (photo.isFailure()) return photo;
  const object = await keepPhoto(listing, photo.data, ports.files);
  if (object.isFailure()) return object;

  return Result.ok({ listing, caller, file: photo.data.file, object: object.data });
}

/** A listing that refused the photo once its bytes were in the store: the object is removed again, and the refusal passed on. */
export async function removeOnRefusal<T>(
  refusal: IResult<T>,
  object: { key: string },
  files: IListingPhotoFiles,
): Promise<IResult<T>> {
  if (refusal.isFailure()) await files.remove(object.key);
  return refusal;
}
