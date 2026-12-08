/** What Messaging asks Booking (ADR 133): every account that made a booking. */
export interface ITravellerAccounts {
  travellerIds(): Promise<string[]>;
}
