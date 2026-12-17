import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for an experience to be archived, for good: nothing of it changes any more. `approvalId` is the person's approval of this very
 * archiving (ADR 100), which a channel that requires one sends and the handler uses once.
 */
export class ArchiveExperienceCommandEvent extends CommandEvent<{ experienceId: string; approvalId?: string }> {}
