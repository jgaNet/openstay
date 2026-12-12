import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyInvoicesController } from '@Contexts/Payments/Presentation/API/REST/Controllers/FastifyInvoicesController';
import {
  CorrectInvoiceBodySchema,
  CorrectInvoiceResSchema,
  DeclareInvoicingDetailsBodySchema,
  DeclareInvoicingDetailsResSchema,
  GetInvoiceResSchema,
  GetInvoicingDetailsResSchema,
  GetIssuedInvoicesResSchema,
  RequestInvoiceBodySchema,
  RequestInvoiceResSchema,
} from '@Contexts/Payments/Presentation/API/REST/Routes/invoices.routes.schema';

/**
 * Mounted at the root, with full paths (ADR 16): the traveller asks for, corrects and reads the invoice of a paid stay; the host declares the
 * details their invoices are issued under and lists the documents issued in their name (traveller invoices, ADR 149).
 */
export const invoiceRoutes = function (
  fastify: FastifyInstance,
  { paymentsModule }: { paymentsModule: Module },
  done: () => void,
) {
  const invoices = new FastifyInvoicesController({ module: paymentsModule });

  fastify.post(
    '/bookings/:id/invoice',
    { schema: { tags: ['payments'], body: RequestInvoiceBodySchema, response: RequestInvoiceResSchema } },
    invoices.requestInvoice.bind(invoices),
  );

  fastify.post(
    '/bookings/:id/invoice/correction',
    { schema: { tags: ['payments'], body: CorrectInvoiceBodySchema, response: CorrectInvoiceResSchema } },
    invoices.correctInvoice.bind(invoices),
  );

  fastify.get(
    '/bookings/:id/invoice',
    { schema: { tags: ['payments'], response: GetInvoiceResSchema } },
    invoices.readInvoice.bind(invoices),
  );

  fastify.put(
    '/hosts/me/invoicing-details',
    {
      schema: {
        tags: ['payments'],
        body: DeclareInvoicingDetailsBodySchema,
        response: DeclareInvoicingDetailsResSchema,
      },
    },
    invoices.declareDetails.bind(invoices),
  );

  fastify.get(
    '/hosts/me/invoicing-details',
    { schema: { tags: ['payments'], response: GetInvoicingDetailsResSchema } },
    invoices.readDetails.bind(invoices),
  );

  fastify.get(
    '/hosts/me/invoices',
    { schema: { tags: ['payments'], response: GetIssuedInvoicesResSchema } },
    invoices.listIssued.bind(invoices),
  );

  done();
};
