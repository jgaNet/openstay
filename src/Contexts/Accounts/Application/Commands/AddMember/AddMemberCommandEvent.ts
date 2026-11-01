import { CommandEvent } from '@Architecture/Domain';

/**
 * The owner of an organisation brings an account in, by its email, as a manager or a viewer. An account already a member
 * gets the permission named instead of a second membership. The permission is checked by the domain, not here.
 */
export class AddMemberCommandEvent extends CommandEvent<{
  organisationId: string;
  email: string;
  permission: string;
}> {}
