import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for an experience moderation suspended to be shown again, with the note of the administrator who reinstates it. `approvalId`
 * is the administrator's approval of this very reinstatement (ADR 100, ADR 117), which a channel that requires one sends.
 */
export class ReinstateExperienceCommandEvent extends CommandEvent<{
  experienceId: string;
  note: string;
  approvalId?: string;
}> {}
