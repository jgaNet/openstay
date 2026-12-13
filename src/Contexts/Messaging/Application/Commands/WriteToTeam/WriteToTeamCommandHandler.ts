import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { MessageText } from '@Contexts/Messaging/Domain/Conversation/MessageText';
import { TeamConversation } from '@Contexts/Messaging/Domain/TeamConversation/TeamConversation';
import { ITeamConversationRepository } from '@Contexts/Messaging/Domain/TeamConversation/Ports/ITeamConversationRepository';

import { WriteToTeamCommandEvent } from './WriteToTeamCommandEvent';

/**
 * A signed-in account writes to the Port Ouvert team (ADR 133): in its conversation with the team, started by this message when there
 * is none. An administrator writing here writes as the account it is, not as the team. The result is the conversation's id.
 */
export class WriteToTeamCommandHandler extends CommandHandler<WriteToTeamCommandEvent> {
  constructor(
    private readonly conversations: ITeamConversationRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: WriteToTeamCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Messaging');
    if (by.isFailure()) return by;

    const text = MessageText.create(payload.text);
    if (text.isFailure()) return text;

    const side = { by: by.data, asTeam: false };
    const sentAt = this.clock();
    let conversation = await this.conversations.findByAccount(by.data.value);
    if (conversation) {
      const written = conversation.write(side, text.data, sentAt);
      if (written.isFailure()) return written;
    } else {
      const started = TeamConversation.open({ account: by.data, side, text: text.data, sentAt });
      if (started.isFailure()) return started;
      conversation = started.data;
    }

    const saved = await this.conversations.save(conversation);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(conversation, context);
    return Result.ok({ conversationId: conversation._id.value });
  }
}
