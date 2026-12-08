import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { TeamConversationNotVisible } from '@Contexts/Messaging/Domain/TeamConversation/TeamConversation';
import { ITeamConversationRepository } from '@Contexts/Messaging/Domain/TeamConversation/Ports/ITeamConversationRepository';
import { IAccountDirectory } from '@Contexts/Messaging/Application/Ports/IAccountDirectory';

import { MarkTeamConversationReadCommandEvent } from './MarkTeamConversationReadCommandEvent';

/**
 * The account marks its conversation with the team read for itself; an administrator marks any one read for the team (ADR 132). An
 * administrator's own conversation is read as the account it is. To anyone else the conversation does not exist.
 */
export class MarkTeamConversationReadCommandHandler extends CommandHandler<MarkTeamConversationReadCommandEvent> {
  constructor(
    private readonly conversations: ITeamConversationRepository,
    private readonly accounts: IAccountDirectory,
  ) {
    super();
  }

  async execute(
    { payload }: MarkTeamConversationReadCommandEvent,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Messaging');
    if (by.isFailure()) return by;

    const conversation = await this.conversations.findById(payload.conversationId);
    if (!conversation) return Result.fail(new TeamConversationNotVisible());

    const asTeam = !conversation.accountId.equals(by.data) && (await this.accounts.isAdministrator(by.data.value));
    const read = conversation.readBy({ by: by.data, asTeam });
    if (read.isFailure()) return read;

    const saved = await this.conversations.save(conversation);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(conversation, context);
    return Result.ok();
  }
}
