import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { IResult } from '@Architecture/Domain';

import { CorrectInvoiceCommandEvent } from '@Contexts/Payments/Application/Commands/CorrectInvoice/CorrectInvoiceCommandEvent';
import { DeclareInvoicingDetailsCommandEvent } from '@Contexts/Payments/Application/Commands/DeclareInvoicingDetails/DeclareInvoicingDetailsCommandEvent';
import { RequestInvoiceCommandEvent } from '@Contexts/Payments/Application/Commands/RequestInvoice/RequestInvoiceCommandEvent';
import { GetInvoiceQueryHandler } from '@Contexts/Payments/Application/Queries/GetInvoice/GetInvoiceQueryHandler';
import { GetInvoicingDetailsQueryHandler } from '@Contexts/Payments/Application/Queries/GetInvoicingDetails/GetInvoicingDetailsQueryHandler';
import { GetIssuedInvoicesQueryHandler } from '@Contexts/Payments/Application/Queries/GetIssuedInvoices/GetIssuedInvoicesQueryHandler';

type Billed = { kind: string; name: string; address: string; vatNumber?: string | null };
type Seller = {
  name: string;
  address: string;
  registrationNumber?: string | null;
  vatNumber?: string | null;
  vatMention?: string | null;
};

/**
 * The host's invoices to the traveller over HTTP (traveller invoices): asking for one, correcting its addressee and declaring the details they are issued under
 * are accepted at once and followed at their operation; the invoice, the host's issued documents and their details are read at once.
 */
export class FastifyInvoicesController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async requestInvoice(
    req: FastifyRequest<{ Params: { id: string }; Body: { billedTo: Billed } }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(
      RequestInvoiceCommandEvent.set({ bookingId: req.params.id, billedTo: req.body.billedTo }),
    );
  }

  async correctInvoice(
    req: FastifyRequest<{ Params: { id: string }; Body: { billedTo: Billed } }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(
      CorrectInvoiceCommandEvent.set({ bookingId: req.params.id, billedTo: req.body.billedTo }),
    );
  }

  async readInvoice(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId)
      return reply.code(401).send({ error: 'Unauthenticated', message: 'Authentication required' });
    const result = await this.#module
      .getQuery(GetInvoiceQueryHandler)
      .handle({ bookingId: req.params.id }, req.executionContext);
    return this.#answer(result, reply);
  }

  async declareDetails(req: FastifyRequest<{ Body: Seller }>, reply: FastifyReply) {
    return reply.acceptCommand(
      DeclareInvoicingDetailsCommandEvent.set({
        name: req.body.name,
        address: req.body.address,
        registrationNumber: req.body.registrationNumber ?? null,
        vatNumber: req.body.vatNumber ?? null,
        vatMention: req.body.vatMention ?? null,
      }),
    );
  }

  async readDetails(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId)
      return reply.code(401).send({ error: 'Unauthenticated', message: 'Authentication required' });
    const result = await this.#module.getQuery(GetInvoicingDetailsQueryHandler).handle(undefined, req.executionContext);
    return this.#answer(result, reply);
  }

  async listIssued(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId)
      return reply.code(401).send({ error: 'Unauthenticated', message: 'Authentication required' });
    const result = await this.#module.getQuery(GetIssuedInvoicesQueryHandler).handle(undefined, req.executionContext);
    return this.#answer(result, reply);
  }

  /** A caller who is not a host is 403; an invoice the caller may not read, or that nobody asked for, is 404. */
  #answer<T>(result: IResult<T>, reply: FastifyReply) {
    if (result.isFailure()) {
      const status = result.error.type === 'NotAHost' ? 403 : result.error.type === 'NotFound' ? 404 : 401;
      return reply.code(status).send({ error: result.error.type, message: result.error.message });
    }
    return result.data;
  }
}
