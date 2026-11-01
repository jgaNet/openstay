/** Who a line of a quote is for: the host, the city (a tax collected for it), or the platform, which takes nothing. */
export type QuoteFor = 'host' | 'external' | 'platform';

/** One named amount of a quote, in cents. */
export interface QuoteLine {
  label: string;
  for: QuoteFor;
  amount: number;
}

/** A quote as a screen reads it: the lines it was given with, frozen when it was given. */
export interface QuoteView {
  id: string;
  listingId: string;
  /** Who asked for the quote; only they read it. The HTTP answer does not show it. */
  travellerId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  nights: number;
  lines: QuoteLine[];
  total: number;
  cancellationPolicy: string;
  /** When the quote stops being valid, as an ISO instant. */
  validUntil: string;
}

/** The total of a quote: the sum of its lines, in cents. */
export function totalOf(lines: QuoteLine[]): number {
  return lines.reduce((sum, line) => sum + line.amount, 0);
}
