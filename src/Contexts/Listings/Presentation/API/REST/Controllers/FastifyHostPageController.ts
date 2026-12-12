import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { OpenHostPageCommandEvent } from '@Contexts/Listings/Application/Commands/OpenHostPage/OpenHostPageCommandEvent';
import { PickHostPageListingsCommandEvent } from '@Contexts/Listings/Application/Commands/PickHostPageListings/PickHostPageListingsCommandEvent';
import { RenameHostPageCommandEvent } from '@Contexts/Listings/Application/Commands/RenameHostPage/RenameHostPageCommandEvent';
import { GetHostPageQueryHandler } from '@Contexts/Listings/Application/Queries/GetHostPage/GetHostPageQueryHandler';
import { GetMyHostPagesQueryHandler } from '@Contexts/Listings/Application/Queries/GetMyHostPages/GetMyHostPagesQueryHandler';

/** A host's page over HTTP (the direct-channel storm): opened, renamed and given its listings; read by anyone by its name. */
export class FastifyHostPageController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** Accepted at once; the page's id is the operation's result. The name, the owner and the caller are decided when it runs. */
  async openPage(req: FastifyRequest<{ Body: { name: string; organisationId?: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(
      OpenHostPageCommandEvent.set({ name: req.body.name, organisationId: req.body.organisationId }),
    );
  }

  /** Accepted at once: the name, and whether the caller may change the page, are decided when it runs. */
  async renamePage(req: FastifyRequest<{ Params: { id: string }; Body: { name: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(RenameHostPageCommandEvent.set({ pageId: req.params.id, name: req.body.name }));
  }

  /** Accepted at once: whether each listing is the owner's is decided when it runs. */
  async pickPageListings(
    req: FastifyRequest<{ Params: { id: string }; Body: { listingIds: string[] } }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(
      PickHostPageListingsCommandEvent.set({ pageId: req.params.id, listingIds: req.body.listingIds }),
    );
  }

  /** The page under this name, to anyone; a name no page has is a 404. */
  async readPage(req: FastifyRequest<{ Params: { name: string } }>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(GetHostPageQueryHandler)
      .handle({ name: req.params.name }, req.executionContext);
    if (result.isFailure()) return reply.code(404).send({ message: result.error.message });
    return result.data;
  }

  /** The pages the signed-in account may change. A caller nobody signed in is a 401. */
  async readMyPages(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module.getQuery(GetMyHostPagesQueryHandler).handle(undefined, req.executionContext);
    if (result.isFailure()) return reply.code(401).send({ message: result.error.message });
    return result.data;
  }
}
