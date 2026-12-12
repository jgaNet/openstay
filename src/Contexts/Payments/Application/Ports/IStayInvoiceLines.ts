/** A stay as its invoice states it: its parties, its dates and guests, and the lines it was booked with, in cents. */
export interface StayInvoiceLines {
  travellerId: string;
  hostId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  /** The booking's lines that carry an amount, as the booking kept them; a discount is a negative line. */
  lines: { label: string; amount: number }[];
  total: number;
  currency: string;
}

/**
 * The lines of a stay for its invoice, as Booking keeps them (traveller invoices): Payments owns the question, Booking's read model
 * answers it. Null for a booking Booking does not know.
 */
export interface IStayInvoiceLines {
  stayInvoiceLines(bookingId: string): Promise<StayInvoiceLines | null>;
}
