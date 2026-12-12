import { IInvoiceNumbers } from '@Contexts/Payments/Application/Ports/IInvoiceNumbers';
import { InvoiceSequence } from '@Contexts/Payments/Domain/Invoice/Invoice';

/** The next number of the host's sequence for the year of `at`, in UTC, taken in the transaction of the document it numbers. */
export async function nextInvoiceSequence(
  numbers: IInvoiceNumbers,
  hostId: string,
  at: Date,
): Promise<InvoiceSequence> {
  const year = at.getUTCFullYear();
  return { year, number: await numbers.take(hostId, year) };
}
