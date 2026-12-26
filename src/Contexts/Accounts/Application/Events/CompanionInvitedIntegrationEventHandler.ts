import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { CompanionInvitedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/TripIntegrationEvents';
import { Email } from '@SharedKernel/Domain';

import { IAccounts } from '@Contexts/Accounts/Application/Ports/IAccounts';
import { IPasswordHasher } from '@Contexts/Accounts/Application/Ports/IPasswordHasher';
import { ITemporaryPasswords } from '@Contexts/Accounts/Application/Ports/ITemporaryPasswords';
import { Account } from '@Contexts/Accounts/Domain/Account/Account';
import { AccountLanguage } from '@Contexts/Accounts/Domain/Account/AccountLanguage';
import { Administrators } from '@Contexts/Accounts/Domain/Account/Administrators';

/**
 * The anti-corruption reaction to a companion invited to a trip (ADR 237): Trips' payload is read here and nowhere else in this
 * context. An address with no account is given one, a traveller reading in the language of the member who invited, with a
 * temporary password for seven days; an account still waiting is given a new one; an account with its own password is given none.
 * Each is announced for Notifications. An administrator's address, a closed or suspended account, is sent nothing.
 */
export class CompanionInvitedIntegrationEventHandler extends EventHandler<CompanionInvitedIntegrationEvent> {
  constructor(
    private readonly accounts: IAccounts,
    private readonly hasher: IPasswordHasher,
    private readonly passwords: ITemporaryPasswords,
    private readonly administrators: Administrators,
    private readonly clock: () => Date,
  ) {
    super();
  }

  async execute(event: CompanionInvitedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { id, email, invitedBy, invitedByName, tripName, invitationUrl } = event.payload;
    const address = Email.create(email);
    if (address.isFailure() || this.administrators.includes(address.data.value)) return Result.ok();

    const invitation = { id, invitedBy, invitedByName, tripName, invitationUrl };
    const temporaryPassword = this.passwords.propose();
    const temporaryPasswordHash = await this.hasher.hash(temporaryPassword);
    const at = this.clock();

    let account = await this.accounts.findByEmail(address.data);
    if (account) {
      const invited = account.inviteAgain({ temporaryPassword, temporaryPasswordHash, invitation, at });
      if (invited.isFailure()) return Result.ok();
    } else {
      const inviter = await this.accounts.findById(invitedBy);
      const made = Account.invite({
        email: address.data,
        language: inviter?.language ?? AccountLanguage.default(),
        temporaryPassword,
        temporaryPasswordHash,
        invitation,
        at,
      });
      if (made.isFailure()) return made;
      account = made.data;
    }

    const saved = await this.accounts.save(account);
    if (saved.isFailure()) return saved;

    publishDomainEvents(account, context);
    return Result.ok();
  }
}
