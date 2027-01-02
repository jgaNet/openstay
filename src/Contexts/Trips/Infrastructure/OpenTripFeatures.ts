import { ITripFeatures } from '@Contexts/Trips/Application/Ports/ITripFeatures';

/** Every feature open to everyone: where no reservations are kept (the tests' wiring). */
export class OpenTripFeatures implements ITripFeatures {
  isOpenTo(): Promise<boolean> {
    return Promise.resolve(true);
  }
}
