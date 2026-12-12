import { IResult } from '@Architecture/Domain';

import { InvoicingDetails } from '@Contexts/Payments/Domain/InvoicingDetails/InvoicingDetails';

/** Loads and saves a host's invoicing details; one set per host, checked at the version it was read at. */
export interface IInvoicingDetailsRepository {
  findByHost(hostId: string): Promise<InvoicingDetails | null>;
  save(details: InvoicingDetails): Promise<IResult<undefined>>;
}
