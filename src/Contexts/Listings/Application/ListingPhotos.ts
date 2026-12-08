import { Id, IResult, NotFoundException, Result } from '@Architecture/Domain';
import { ListingCaller } from '@SharedKernel/Domain';

import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';
import { ListingPhoto } from '@Contexts/Listings/Domain/Listing/ListingPhoto';
import { ListingPhotoFile } from '@Contexts/Listings/Domain/Listing/ListingPhotoFile';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { IListingPhotoFiles } from '@Contexts/Listings/Application/Ports/IListingPhotoFiles';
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
 * What both ways in share before the listing decides (feature listing-photos): the file is checked by the domain first (its name,
 * its size, its type read from the bytes), the listing is loaded with who acts on it, and the bytes go to the object store under a key
 * of the listing's with an unguessable name — inside the command's transaction, so that a store that refuses records nothing. The
 * handler then asks the listing to take the photo at the store's public address, and removes the object again should the listing
 * refuse (its host's refusal, an archived listing, the twenty-first photo): `removeOnRefusal` is that step.
 */
export async function preparePhoto(
  { listingId, name, bytes }: { listingId: string; name: unknown; bytes: Uint8Array },
  by: Id,
  ports: { listings: IListingRepository; collaborators: ICollaborators; files: IListingPhotoFiles },
): Promise<
  IResult<{ listing: Listing; caller: ListingCaller; file: ListingPhotoFile; object: { key: string; url: string } }>
> {
  const file = ListingPhotoFile.create(name, bytes);
  if (file.isFailure()) return file;

  const listing = await ports.listings.findById(listingId);
  if (!listing) return Result.fail(new NotFoundException('Listings', 'Listing not found'));
  const caller = await callerOf(listing.organisationId, by, ports.collaborators);

  const key = `listings/${listing._id.value}/${Id.generate().value}`;
  const kept = await ports.files.put(key, { type: file.data.type, bytes });
  if (kept.isFailure()) return kept;

  return Result.ok({ listing, caller, file: file.data, object: { key, url: kept.data.url } });
}

/** The file a photo is sent as, checked by the domain (its name, its size, its type read from the bytes), whoever sends it. */
export function photoFileOf(name: unknown, bytes: Uint8Array): IResult<ListingPhotoFile> {
  return ListingPhotoFile.create(name, bytes);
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
