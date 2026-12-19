import { ITripPictures, TripPicture } from '@Contexts/Trips/Application/Ports/ITripPictures';

/** No source of pictures configured (ADR 190): the places are proposed without one. */
export class NoTripPictures implements ITripPictures {
  async picturesOf(): Promise<Map<string, TripPicture>> {
    return new Map();
  }
}
