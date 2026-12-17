import { CommandEvent } from '@Architecture/Domain';

import { AnswerAppealPayload } from '@Contexts/Moderation/Application/Commands/AnswerAppeal/AnswerAppealPayload';

/** An administrator other than the one who decided answers an appeal: the decision is reversed, with a note of 1 to 500 characters. */
export class ReverseAppealCommandEvent extends CommandEvent<AnswerAppealPayload> {}
