import { InvoicingDetailsView } from '@Contexts/Payments/Domain/InvoicingDetails/InvoicingDetailsReadModels';

/** A host's invoicing details as a read model. Never an aggregate. */
export interface IInvoicingDetailsQueries {
  findViewByHost(hostId: string): Promise<InvoicingDetailsView | null>;
}
