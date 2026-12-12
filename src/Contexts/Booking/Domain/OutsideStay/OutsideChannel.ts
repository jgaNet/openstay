/**
 * The channel a stay taken elsewhere came through (the outside-stays storm): one of a closed list. `bookingCom` is Booking.com; `phone`
 * and `direct` are the host's own; `other` is any channel the list does not name.
 */
export const OUTSIDE_CHANNELS = ['airbnb', 'bookingCom', 'vrbo', 'phone', 'direct', 'other'] as const;

export type OutsideChannel = (typeof OUTSIDE_CHANNELS)[number];

/** Whether a value is one of the channels, as it is written. */
export function isOutsideChannel(raw: unknown): raw is OutsideChannel {
  return OUTSIDE_CHANNELS.some(each => each === raw);
}

/**
 * The channel of an imported stay, guessed from its calendar's address (the outside-stays storm): an address on airbnb's, Booking.com's
 * or Vrbo's site is that channel; any other is `other`. The host may change it when completing the stay.
 */
export function channelOfCalendar(url: string): OutsideChannel {
  let labels: string[];
  try {
    labels = new URL(url).hostname.toLowerCase().split('.');
  } catch {
    return 'other';
  }
  if (labels.includes('airbnb')) return 'airbnb';
  if (labels.some((label, i) => label === 'booking' && labels[i + 1] === 'com')) return 'bookingCom';
  if (labels.includes('vrbo')) return 'vrbo';
  return 'other';
}

/**
 * Whether a channel collects the tourist tax for the host, unless the host said otherwise (the outside-stays storm): airbnb does, every
 * other channel does not, and so does a stay whose channel is not said.
 */
export function collectsTouristTaxByDefault(channel: OutsideChannel | null): boolean {
  return channel === 'airbnb';
}
