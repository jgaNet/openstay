import { IntegrationEvent } from '@Architecture/Domain/EventTypes';

/** Who a reservation names, as Activations says it: an organisation, or an account, by its id (ADR 219). */
export interface ReservationBeneficiary {
  kind: 'organisation' | 'account';
  id: string;
}

/**
 * A feature's reservation ends within thirty days, as Activations says it to Notifications (the feature-reservations storm): `feature`
 * is the reservable feature's public name, the thing it announces, and `description` what it is, in the product's words; `until` is
 * the instant it opens to everyone, in ISO 8601; `beneficiaries` the organisations and accounts the reservation names then, each of
 * which is told — an account itself, an organisation's owner and managers — to extend it if it wishes. `at` is when the sweep found
 * it. Said once per reservation and end date, again for a date extended after it; delivery is at least once.
 */
export interface FeatureReservationEndingPayload {
  feature: string;
  description: string;
  beneficiaries: ReservationBeneficiary[];
  until: string;
  at: string;
}

export class FeatureReservationEndingIntegrationEvent extends IntegrationEvent<FeatureReservationEndingPayload> {}
