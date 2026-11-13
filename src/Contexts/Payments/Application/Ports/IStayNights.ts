import { StayNightsLine } from '@Contexts/Payments/Domain/HostsReport/HostsReport';

/**
 * The stays that check in from one day up to another, both included, as Booking states them: the nights they take by their current
 * dates, their host, their listing and their currency (feature 94, ADR 93). Payments owns the question; Booking's read model answers it.
 */
export interface IStayNights {
  stayNightsCheckingIn(from: string, to: string): Promise<StayNightsLine[]>;
}
