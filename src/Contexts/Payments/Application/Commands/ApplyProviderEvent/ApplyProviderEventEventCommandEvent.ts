import { CommandEvent } from '@Architecture/Domain';

/**
 * What the provider told by a webhook whose signature held: its event as it came. Anyone may send it; the signature,
 * checked before, is what lets it in, and what the application acts on is the handler's to decide.
 *
 * The command is ApplyProviderEvent; the class says "Event" twice because the tools strip one trailing "Event" from a
 * command event's name to find its public name, and would otherwise read the command as ApplyProvider.
 */
export class ApplyProviderEventEventCommandEvent extends CommandEvent<{
  id: unknown;
  type: unknown;
  created: unknown;
  data: unknown;
}> {}
