/**
 * What each booking cost in a month (feature 82): the running costs and the provider's fees of the month, divided by the bookings confirmed
 * in it, rounded half up to the cent, in whole cents. `null` when there was no booking, since there is nothing to divide by.
 */
export function costPerBookingOf(runningCosts: number, providerFees: number, bookings: number): number | null {
  if (bookings <= 0) return null;
  const total = runningCosts + providerFees;
  // round(total / bookings) half up, in integers: floor((2 * total + bookings) / (2 * bookings)).
  return Math.floor((2 * total + bookings) / (2 * bookings));
}
