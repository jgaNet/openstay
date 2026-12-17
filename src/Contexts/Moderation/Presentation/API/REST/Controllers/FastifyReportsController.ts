import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { ReportListingCommandEvent } from '@Contexts/Moderation/Application/Commands/ReportListing/ReportListingCommandEvent';
import { ReportExperienceCommandEvent } from '@Contexts/Moderation/Application/Commands/ReportExperience/ReportExperienceCommandEvent';
import { DismissReportCommandEvent } from '@Contexts/Moderation/Application/Commands/DismissReport/DismissReportCommandEvent';
import { UpholdReportCommandEvent } from '@Contexts/Moderation/Application/Commands/UpholdReport/UpholdReportCommandEvent';
import { AppealReportCommandEvent } from '@Contexts/Moderation/Application/Commands/AppealReport/AppealReportCommandEvent';
import { ConfirmAppealCommandEvent } from '@Contexts/Moderation/Application/Commands/ConfirmAppeal/ConfirmAppealCommandEvent';
import { ReverseAppealCommandEvent } from '@Contexts/Moderation/Application/Commands/ReverseAppeal/ReverseAppealCommandEvent';
import { GetOpenAppealsQueryHandler } from '@Contexts/Moderation/Application/Queries/GetOpenAppeals/GetOpenAppealsQueryHandler';
import { GetOpenReportsQueryHandler } from '@Contexts/Moderation/Application/Queries/GetOpenReports/GetOpenReportsQueryHandler';
import { GetReportQueryHandler } from '@Contexts/Moderation/Application/Queries/GetReport/GetReportQueryHandler';

/** The administrators' reports over HTTP, and a signed-in account's report of a listing or an experience (ADR 65, ADR 66). */
export class FastifyReportsController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** Answered at once, as request 1 says: whether the caller may report the listing, and why, are decided when the operation runs; `{ id }` is the report's. */
  async reportListing(
    req: FastifyRequest<{ Params: { id: string }; Body: { reason: string; details?: string } }>,
    reply: FastifyReply,
  ) {
    return reply.awaitCommand(
      ReportListingCommandEvent.set({
        listingId: req.params.id,
        reason: req.body.reason,
        details: req.body.details,
      }),
      { status: 201 },
    );
  }

  /** Answered at once, as a listing's report: whether the caller may report the experience is decided when the operation runs; `{ id }` is the report's. */
  async reportExperience(
    req: FastifyRequest<{ Params: { id: string }; Body: { reason: string; details?: string } }>,
    reply: FastifyReply,
  ) {
    return reply.awaitCommand(
      ReportExperienceCommandEvent.set({
        experienceId: req.params.id,
        reason: req.body.reason,
        details: req.body.details,
      }),
      { status: 201 },
    );
  }

  /** The queue, the oldest open report first. */
  async list(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module.getQuery(GetOpenReportsQueryHandler).handle({}, req.executionContext);
    if (result.isFailure()) return reply.code(this.#status(result.error.type)).send({ message: result.error.message });
    return result.data;
  }

  /** Any report, open or closed, by its id. */
  async get(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module
      .getQuery(GetReportQueryHandler)
      .handle({ id: req.params.id }, req.executionContext);
    if (result.isFailure()) return reply.code(this.#status(result.error.type)).send({ message: result.error.message });
    return result.data;
  }

  /** Closes the report as dismissed: `{ id, status }` once it is done, a refusal named by its rule otherwise. */
  async dismiss(
    req: FastifyRequest<{ Params: { id: string }; Body: { note: string; approvalId?: string } }>,
    reply: FastifyReply,
  ) {
    return reply.awaitCommand(
      DismissReportCommandEvent.set({ reportId: req.params.id, note: req.body.note, approvalId: req.body.approvalId }),
    );
  }

  /** Closes the report as upheld: `{ id, status }` once it is done, a refusal named by its rule otherwise. */
  async uphold(
    req: FastifyRequest<{ Params: { id: string }; Body: { note: string; approvalId?: string } }>,
    reply: FastifyReply,
  ) {
    return reply.awaitCommand(
      UpholdReportCommandEvent.set({ reportId: req.params.id, note: req.body.note, approvalId: req.body.approvalId }),
    );
  }

  /** The appeals waiting for an answer, the oldest first (ADR 154). */
  async listAppeals(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });

    const result = await this.#module.getQuery(GetOpenAppealsQueryHandler).handle({}, req.executionContext);
    if (result.isFailure()) return reply.code(this.#status(result.error.type)).send({ message: result.error.message });
    return result.data;
  }

  /** The person an upheld decision concerns appeals it: `{ id, appeal }` once it is done, a refusal named by its rule otherwise. */
  async appeal(req: FastifyRequest<{ Params: { id: string }; Body: { reason: string } }>, reply: FastifyReply) {
    return reply.awaitCommand(AppealReportCommandEvent.set({ reportId: req.params.id, reason: req.body.reason }));
  }

  /** Another administrator confirms the decision appealed: `{ id, appeal }` once it is done, a refusal named otherwise. */
  async confirmAppeal(
    req: FastifyRequest<{ Params: { id: string }; Body: { note: string; approvalId?: string } }>,
    reply: FastifyReply,
  ) {
    return reply.awaitCommand(
      ConfirmAppealCommandEvent.set({ reportId: req.params.id, note: req.body.note, approvalId: req.body.approvalId }),
    );
  }

  /** Another administrator reverses the decision appealed: `{ id, appeal }` once it is done, a refusal named otherwise. */
  async reverseAppeal(
    req: FastifyRequest<{ Params: { id: string }; Body: { note: string; approvalId?: string } }>,
    reply: FastifyReply,
  ) {
    return reply.awaitCommand(
      ReverseAppealCommandEvent.set({ reportId: req.params.id, note: req.body.note, approvalId: req.body.approvalId }),
    );
  }

  #status(type: string): number {
    return type === 'NotAnAdministrator' ? 403 : type === 'ReportNotFound' ? 404 : 400;
  }
}
