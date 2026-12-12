import { IBookingQueries } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';
import { IStayInvoiceLines, StayInvoiceLines } from '@Contexts/Payments/Application/Ports/IStayInvoiceLines';

/**
 * Answers Payments' `IStayInvoiceLines` from Booking's read model (traveller invoices): the stay's parties, dates and guests, and the
 * lines it was booked with, as the booking kept them; a line of no amount is left out of the invoice.
 */
export class BookingStayInvoiceLines implements IStayInvoiceLines {
  constructor(private readonly bookings: IBookingQueries) {}

  async stayInvoiceLines(bookingId: string): Promise<StayInvoiceLines | null> {
    const booking = await this.bookings.findView(bookingId);
    if (!booking) return null;
    return {
      travellerId: booking.travellerId,
      hostId: booking.hostId,
      checkIn: booking.checkIn,
      checkOut: booking.checkOut,
      guests: booking.guests,
      lines: booking.lines.filter(line => line.amount !== 0).map(line => ({ label: line.label, amount: line.amount })),
      total: booking.total,
      currency: booking.currency,
    };
  }
}
