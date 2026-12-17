import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for a draft experience to be published: anyone reads it and finds it near its place. `approvalId` is the person's approval of
 * this very publication (ADR 100), which a channel that requires one sends and the handler uses once.
 */
export class PublishExperienceCommandEvent extends CommandEvent<{ experienceId: string; approvalId?: string }> {}
