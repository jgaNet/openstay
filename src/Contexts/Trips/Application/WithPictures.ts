import { ITripPictures } from '@Contexts/Trips/Application/Ports/ITripPictures';
import { ImageCredit } from '@Contexts/Trips/Domain/Trip/ReadModels';

type Proposed = {
  id: string;
  title: string;
  place: { lat: number; lng: number };
  imageUrl: string | null;
  imageCredit: ImageCredit | null;
};

/**
 * The places proposed, each given the picture found for it where its source gave none (ADR 190), with whom it shows and under which
 * licence; a place with no picture found is proposed as it was.
 */
export async function withPictures<T extends Proposed>(
  pictures: ITripPictures,
  proposed: T[],
  lang: 'fr' | 'en',
): Promise<T[]> {
  const wanted = proposed
    .filter(each => !each.imageUrl)
    .map(each => ({ id: each.id, title: each.title, lat: each.place.lat, lng: each.place.lng }));
  if (!wanted.length) return proposed;
  const found = await pictures.picturesOf(wanted, lang);
  return proposed.map(each => {
    const picture = each.imageUrl ? undefined : found.get(each.id);
    return picture
      ? {
          ...each,
          imageUrl: picture.url,
          imageCredit: { author: picture.author, licence: picture.licence, page: picture.page },
        }
      : each;
  });
}
