import { CommandHandler, ExecutionContext, IOperation } from '@Architecture/Application';
import { Id, IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { Audience } from '@Contexts/Messaging/Domain/Broadcast/Audience';
import { Broadcast } from '@Contexts/Messaging/Domain/Broadcast/Broadcast';
import { IBroadcastRepository } from '@Contexts/Messaging/Domain/Broadcast/Ports/IBroadcastRepository';
import { MessageText } from '@Contexts/Messaging/Domain/Conversation/MessageText';
import { TeamConversation } from '@Contexts/Messaging/Domain/TeamConversation/TeamConversation';
import { NotAnAdministrator } from '@Contexts/Messaging/Domain/TeamConversation/TeamConversationExceptions';
import { ITeamConversationRepository } from '@Contexts/Messaging/Domain/TeamConversation/Ports/ITeamConversationRepository';
import { recipientsOf, TeamAudiencePorts } from '@Contexts/Messaging/Application/TeamAudiences';
import { IApprovals } from '@Contexts/Messaging/Application/Ports/IApprovals';
import { runOnApproval } from '@SharedKernel/Application/Approvals';
import { digestOfBroadcast } from '@Contexts/Messaging/Domain/Broadcast/BroadcastDigest';

import { MessageAccountsCommandEvent } from './MessageAccountsCommandEvent';

/** What a message to an audience answers: the broadcast, how many accounts it reached, and the conversation of a lone recipient. */
export interface MessageAccountsResult {
  broadcastId: string;
  recipients: number;
  conversationId: string | null;
}

/**
 * An administrator writes, as the Akoste team, to an audience (ADR 133). The audience is read now; the broadcast decides whether
 * it may be sent (a chosen account that is not open, an audience of nobody), and the message is then written in the team conversation
 * of each recipient, started where there is none, in this one transaction: it reaches all of them or none. A conflict with an
 * account writing at the same moment runs it again, on what that account wrote. Asked by an assistant, it runs on the
 * administrator's approval (ADR 100), bound to the digest of the audience and the text.
 */
export class MessageAccountsCommandHandler extends CommandHandler<MessageAccountsCommandEvent> {
  constructor(
    private readonly broadcasts: IBroadcastRepository,
    private readonly conversations: ITeamConversationRepository,
    private readonly audiences: TeamAudiencePorts,
    private readonly clock: Clock,
    private readonly approvals: IApprovals,
  ) {
    super();
  }

  /** A message asked with an approval uses it first, for the audience and the text it carries, and gives it back when refused. */
  override async handle(
    operation: IOperation<MessageAccountsCommandEvent>,
  ): Promise<IOperation<MessageAccountsCommandEvent>> {
    const { audience, text } = operation.event.payload;
    const accountIds = Array.isArray(audience?.accountIds) ? audience.accountIds.map(String) : [];
    return runOnApproval(
      operation,
      this.approvals,
      'MessageAccounts',
      // The accounts are named only for an audience that lists them; the approval carries none for any other.
      { id: String(audience?.kind ?? ''), arguments: { text, ...(accountIds.length ? { accountIds } : {}) } },
      async () =>
        digestOfBroadcast({
          kind: String(audience?.kind ?? ''),
          accountIds,
          text: String(text ?? ''),
        }),
      this.clock(),
      each => super.handle(each),
    );
  }

  protected async guard(_: MessageAccountsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Messaging');
    if (caller.isFailure()) return caller;
    if (!(await this.audiences.accounts.isAdministrator(caller.data.value)))
      return Result.fail(new NotAnAdministrator());
    return Result.ok();
  }

  /** Runs once on its approval, ever, whatever crash or retry came between (ADR 203); any number of times without one. */
  protected override runKey(event: MessageAccountsCommandEvent): string | null {
    return event.payload.approvalId ?? null;
  }

  async execute({ payload }: MessageAccountsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Messaging');
    if (by.isFailure()) return by;

    const audience = Audience.create(payload.audience ?? { kind: undefined });
    if (audience.isFailure()) return audience;
    const text = MessageText.create(payload.text);
    if (text.isFailure()) return text;

    const sentAt = this.clock();
    const broadcast = Broadcast.toAudience({
      by: by.data,
      audience: audience.data,
      recipients: await recipientsOf(audience.data, this.audiences, by.data.value),
      text: text.data,
      sentAt,
    });
    if (broadcast.isFailure()) return broadcast;

    const saved = await this.broadcasts.save(broadcast.data);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(broadcast.data, context);

    const side = { by: by.data, asTeam: true };
    let conversationId: string | null = null;
    for (const accountId of broadcast.data.recipients) {
      const existing = await this.conversations.findByAccount(accountId);
      let conversation: TeamConversation;
      if (existing) {
        const written = existing.write(side, text.data, sentAt);
        if (written.isFailure()) return written;
        conversation = existing;
      } else {
        const started = TeamConversation.open({ account: new Id(accountId), side, text: text.data, sentAt });
        if (started.isFailure()) return started;
        conversation = started.data;
      }
      const stored = await this.conversations.save(conversation);
      if (stored.isFailure()) return stored;
      this.publishDomainEvents(conversation, context);
      conversationId = conversation._id.value;
    }

    const recipients = broadcast.data.recipients.length;
    const result: MessageAccountsResult = {
      broadcastId: broadcast.data._id.value,
      recipients,
      conversationId: recipients === 1 ? conversationId : null,
    };
    return Result.ok(result);
  }
}
