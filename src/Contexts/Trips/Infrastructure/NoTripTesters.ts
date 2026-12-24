import { ITripTesters } from '@Contexts/Trips/Application/Ports/ITripTesters';

/** No account is a test account: every other day is refused AsOfForTestersOnly (ADR 230). */
export class NoTripTesters implements ITripTesters {
  async isTester(): Promise<boolean> {
    return false;
  }
}
