/**
 * A picture of a place proposed around a stage, where its source gave none (ADR 190): an image an open encyclopedia shows for the same
 * place, with whom and under which licence it is shown, and the page that says so.
 */
export interface TripPicture {
  /** The image, at an address of the encyclopedia's media server (https only). */
  url: string;
  /** The image's own page, which credits it in full. */
  page: string;
  author: string | null;
  licence: string | null;
}

/** A place a picture is looked for: its name and its point. */
export interface PictureWanted {
  id: string;
  title: string;
  lat: number;
  lng: number;
}

/**
 * Where the pictures of the places proposed come from (ADR 190). A picture is a nicety, never a refusal: a source that is not
 * configured, fails or knows no place answers no picture, and the places are proposed without one.
 */
export interface ITripPictures {
  /** The pictures found, by the id of the place each shows; a place with none is absent. */
  picturesOf(places: PictureWanted[], lang: 'fr' | 'en'): Promise<Map<string, TripPicture>>;
}
