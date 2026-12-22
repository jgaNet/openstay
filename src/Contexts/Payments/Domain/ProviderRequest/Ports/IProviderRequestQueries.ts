import { ProviderRequestInFlightView } from '@Contexts/Payments/Domain/ProviderRequest/ProviderRequestReadModels';

/** The read side of the journal (ADR 206): the requests with no certain answer, the oldest first. */
export interface IProviderRequestQueries {
  inFlight(limit: number): Promise<ProviderRequestInFlightView[]>;
}
