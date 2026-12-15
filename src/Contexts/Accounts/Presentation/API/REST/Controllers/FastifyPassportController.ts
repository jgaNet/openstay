import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { IResult } from '@Architecture/Domain';

import { DescribePassportCommandEvent } from '@Contexts/Accounts/Application/Commands/DescribePassport/DescribePassportCommandEvent';
import { RemovePassportPhotoCommandEvent } from '@Contexts/Accounts/Application/Commands/RemovePassportPhoto/RemovePassportPhotoCommandEvent';
import { ReportPassportPhotoCommandEvent } from '@Contexts/Accounts/Application/Commands/ReportPassportPhoto/ReportPassportPhotoCommandEvent';
import { SetPassportPhotoCommandEvent } from '@Contexts/Accounts/Application/Commands/SetPassportPhoto/SetPassportPhotoCommandEvent';
import { OpenPassportPhotoUploadLinkCommandEvent } from '@Contexts/Accounts/Application/Commands/OpenPassportPhotoUploadLink/OpenPassportPhotoUploadLinkCommandEvent';
import { SetPassportPhotoByLinkCommandEvent } from '@Contexts/Accounts/Application/Commands/SetPassportPhotoByLink/SetPassportPhotoByLinkCommandEvent';
import { GetPassportPhotoUploadLinkQueryHandler } from '@Contexts/Accounts/Application/Queries/GetPassportPhotoUploadLink/GetPassportPhotoUploadLinkQueryHandler';
import { SetPassportPhotoFromUrlCommandEvent } from '@Contexts/Accounts/Application/Commands/SetPassportPhotoFromUrl/SetPassportPhotoFromUrlCommandEvent';
import { SetPassportVisibilityCommandEvent } from '@Contexts/Accounts/Application/Commands/SetPassportVisibility/SetPassportVisibilityCommandEvent';
import { SetTravelPreferencesCommandEvent } from '@Contexts/Accounts/Application/Commands/SetTravelPreferences/SetTravelPreferencesCommandEvent';
import { GetMyPassportQueryHandler } from '@Contexts/Accounts/Application/Queries/GetMyPassport/GetMyPassportQueryHandler';
import { GetPassportPhotoQueryHandler } from '@Contexts/Accounts/Application/Queries/GetPassportPhoto/GetPassportPhotoQueryHandler';
import { GetTravellerPassportQueryHandler } from '@Contexts/Accounts/Application/Queries/GetTravellerPassport/GetTravellerPassportQueryHandler';

/** A refusal of a read, answered at once: 401 for a caller not signed in, 403 for one the passport is not shown to, 404 else. */
const STATUS: Record<string, number> = { NotAllowed: 401, PassportNotShared: 403, NotFound: 404 };

/** A traveller's passport over HTTP (ADR 145). */
export class FastifyPassportController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** Accepted at once; every value is the passport's to refuse when the operation runs. */
  async describe(
    req: FastifyRequest<{
      Body: { firstName: string; lastName: string; presentation: string; languages: string[]; city: string };
    }>,
    reply: FastifyReply,
  ) {
    const { firstName, lastName, presentation, languages, city } = req.body;
    return reply.acceptCommand(
      DescribePassportCommandEvent.set({ firstName, lastName, presentation, languages, city }),
    );
  }

  async setVisibility(req: FastifyRequest<{ Body: { shown: Record<string, boolean> } }>, reply: FastifyReply) {
    return reply.acceptCommand(SetPassportVisibilityCommandEvent.set({ shown: req.body.shown }));
  }

  /** The photo is the body; its type is read from its bytes when the operation runs, whose result is `{ id, url }`. */
  async setPhoto(req: FastifyRequest<{ Body: Buffer | undefined }>, reply: FastifyReply) {
    return reply.acceptCommand(SetPassportPhotoCommandEvent.set({ bytes: new Uint8Array(req.body ?? []) }));
  }

  /** The photo is what the address holds, fetched when the operation runs, whose result is `{ id, url }`. */
  async setPhotoFromUrl(req: FastifyRequest<{ Body: { url: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(SetPassportPhotoFromUrlCommandEvent.set({ url: req.body.url }));
  }

  /** Answered at once, `{ url, expiresAt }`: the assistant hands the link on. */
  async openPhotoUploadLink(_: FastifyRequest, reply: FastifyReply) {
    return reply.awaitCommand(OpenPassportPhotoUploadLinkCommandEvent.set({}));
  }

  /** The upload link as its page reads it, for whoever holds it; a link nobody opened is a 404. */
  async photoUploadLink(req: FastifyRequest<{ Params: { secret: string } }>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(GetPassportPhotoUploadLinkQueryHandler)
      .handle({ secret: req.params.secret }, req.executionContext);
    if (result.isFailure()) {
      const error = result.error as { type?: string; message: string };
      return reply.code(404).send({ error: error.type, message: error.message });
    }
    return result.data;
  }

  /**
   * Accepted at once, without signing in: the link is the proof. Whether it is still open, and the photo's type and size, are
   * decided when the operation runs; its result is `{ id, url }`.
   */
  async setPhotoByLink(
    req: FastifyRequest<{ Params: { secret: string }; Body: Buffer | undefined }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(
      SetPassportPhotoByLinkCommandEvent.set({ secret: req.params.secret, bytes: new Uint8Array(req.body ?? []) }),
    );
  }

  async removePhoto(_: FastifyRequest, reply: FastifyReply) {
    return reply.acceptCommand(RemovePassportPhotoCommandEvent.set({}));
  }

  async setPreferences(
    req: FastifyRequest<{
      Body: { adults: number; children: number; pet: boolean; settings: string[]; currency: string | null };
    }>,
    reply: FastifyReply,
  ) {
    const { adults, children, pet, settings, currency } = req.body;
    return reply.acceptCommand(SetTravelPreferencesCommandEvent.set({ adults, children, pet, settings, currency }));
  }

  /** Accepted at once; whether the caller may report the photo is the operation's to say. */
  async reportPhoto(req: FastifyRequest<{ Params: { id: string }; Body: { reason: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(
      ReportPassportPhotoCommandEvent.set({ accountId: req.params.id, reason: req.body.reason }),
    );
  }

  async mine(req: FastifyRequest, reply: FastifyReply) {
    const result = await this.#module.getQuery(GetMyPassportQueryHandler).handle(undefined, req.executionContext);
    return this.#answer(result, reply);
  }

  async traveller(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(GetTravellerPassportQueryHandler)
      .handle({ accountId: req.params.id }, req.executionContext);
    return this.#answer(result, reply);
  }

  /** The photo's bytes, never cached by a shared cache: it is shown only to whom the passport is. */
  async photo(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(GetPassportPhotoQueryHandler)
      .handle({ photoId: req.params.id }, req.executionContext);
    if (result.isFailure()) return this.#answer(result, reply);
    return reply
      .header('cache-control', 'private, max-age=3600')
      .type(result.data.type)
      .send(Buffer.from(result.data.bytes));
  }

  #answer<T>(result: IResult<T>, reply: FastifyReply) {
    if (result.isFailure()) {
      return reply
        .code(STATUS[result.error.type] ?? 422)
        .send({ error: result.error.type, message: result.error.message });
    }
    return result.data;
  }
}
