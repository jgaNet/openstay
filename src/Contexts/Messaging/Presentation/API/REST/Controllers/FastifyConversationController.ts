import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { MarkConversationReadCommandEvent } from '@Contexts/Messaging/Application/Commands/MarkConversationRead/MarkConversationReadCommandEvent';
import { ReportMessageCommandEvent } from '@Contexts/Messaging/Application/Commands/ReportMessage/ReportMessageCommandEvent';
import { SendMessageCommandEvent } from '@Contexts/Messaging/Application/Commands/SendMessage/SendMessageCommandEvent';
import { StartConversationCommandEvent } from '@Contexts/Messaging/Application/Commands/StartConversation/StartConversationCommandEvent';
import { UploadAttachmentCommandEvent } from '@Contexts/Messaging/Application/Commands/UploadAttachment/UploadAttachmentCommandEvent';
import { GetAttachmentQueryHandler } from '@Contexts/Messaging/Application/Queries/GetAttachment/GetAttachmentQueryHandler';
import { GetConversationQueryHandler } from '@Contexts/Messaging/Application/Queries/GetConversation/GetConversationQueryHandler';
import { GetMyConversationsQueryHandler } from '@Contexts/Messaging/Application/Queries/GetMyConversations/GetMyConversationsQueryHandler';
import { GetUnreadMessagesQueryHandler } from '@Contexts/Messaging/Application/Queries/GetUnreadMessages/GetUnreadMessagesQueryHandler';

/** The conversations: a command is accepted at once and its outcome followed by the operation; a read answers now. */
export class FastifyConversationController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** Accepted at once: the text is checked by the domain when the operation runs; the conversation's id is its result. */
  async start(
    req: FastifyRequest<{ Body: { listingId: string; text: string; bookingId?: string | null } }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(StartConversationCommandEvent.set({ ...req.body }));
  }

  /** Accepted at once: whether the caller may write in it, the text, and the uploads named, are checked when the operation runs. */
  async send(
    req: FastifyRequest<{ Params: { id: string }; Body: { text: string; attachmentIds?: string[] } }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(
      SendMessageCommandEvent.set({
        conversationId: req.params.id,
        text: req.body.text,
        attachmentIds: req.body.attachmentIds ?? [],
      }),
    );
  }

  /**
   * The file is the body, and its name the query: the domain checks the name, the size and the type read from the bytes when the
   * operation runs. It is answered when it has run, `{ id, type, size }`, or with the refusal, named by the rule that refused it.
   */
  async upload(
    req: FastifyRequest<{ Params: { id: string }; Querystring: { name: string }; Body: Buffer | undefined }>,
    reply: FastifyReply,
  ) {
    return reply.awaitCommand(
      UploadAttachmentCommandEvent.set({
        conversationId: req.params.id,
        name: req.query.name,
        bytes: new Uint8Array(req.body ?? []),
      }),
      { status: 201 },
    );
  }

  /** The file's bytes as uploaded, with its type; to anyone who may not download it, and for an id that is not there, a 404. */
  async attachment(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetAttachmentQueryHandler)
      .handle({ id: req.params.id }, req.executionContext);
    if (result.isFailure()) return reply.code(404).send({ message: result.error.message });
    return reply.type(result.data.type).send(Buffer.from(result.data.bytes));
  }

  /** Accepted at once: whether the caller may report the message, and the reason, are decided when the operation runs; the report's id is its result. */
  async report(req: FastifyRequest<{ Params: { id: string }; Body: { reason: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(ReportMessageCommandEvent.set({ messageId: req.params.id, reason: req.body.reason }));
  }

  /** Accepted at once: the conversation is marked read by the caller when the operation runs, if the caller reads it. */
  async read(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(MarkConversationReadCommandEvent.set({ conversationId: req.params.id }));
  }

  /** The conversation, to its parties only; to anyone else, and for an id that is not there, a 404. */
  async get(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetConversationQueryHandler)
      .handle({ id: req.params.id }, req.executionContext);
    if (result.isFailure()) return reply.code(404).send({ message: result.error.message });
    return result.data;
  }

  /** Every conversation the caller may read, the latest message first. */
  async mine(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module.getQuery(GetMyConversationsQueryHandler).handle({}, req.executionContext);
    if (result.isFailure()) return reply.code(401).send({ message: result.error.message });
    return result.data;
  }

  /** The caller's unread messages in all the conversations the caller reads. */
  async unread(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module.getQuery(GetUnreadMessagesQueryHandler).handle({}, req.executionContext);
    if (result.isFailure()) return reply.code(401).send({ message: result.error.message });
    return result.data;
  }
}
