/**
 * The next number of a host's sequence for a year (traveller invoices): one sequence per host and per year, invoices and credit notes
 * in it together, with no gap. It is taken in the transaction that issues the document, so a rolled-back issue gives its number back.
 */
export interface IInvoiceNumbers {
  take(hostId: string, year: number): Promise<number>;
}
