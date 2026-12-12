import { InvoiceSeller } from './InvoicingDetails';

/** A host's invoicing details as their page reads them; `declared` is false, with empty fields, while they have declared none. */
export interface InvoicingDetailsView extends InvoiceSeller {
  declared: boolean;
}
