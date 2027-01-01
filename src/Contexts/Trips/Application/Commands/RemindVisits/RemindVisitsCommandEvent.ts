import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for the members' reminders before their visits whose time has come to be told on their devices (the storm
 * visit-reminder-push): the jobs send it on their timer, by nobody. It names no one, and the time is the handler's, read when it runs.
 */
export class RemindVisitsCommandEvent extends CommandEvent<Record<string, never>> {}
