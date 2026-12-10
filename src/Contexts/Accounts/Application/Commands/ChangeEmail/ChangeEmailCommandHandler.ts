import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Email } from '@SharedKernel/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { refuseDelegated } from '@Contexts/Accounts/Application/PersonOnly';

import { IAccounts } from '@Contexts/Accounts/Application/Ports/IAccounts';
import { EmailAlreadyUsed } from '@Contexts/Accounts/Domain/Account/AccountExceptions';

import { ChangeEmailCommandEvent } from './ChangeEmailCommandEvent';

/**
 * The caller changes its email (request 76). The address must look like one, which the value object decides (the case of it does
 * not count), and no other account may use it: the account's own address is no other account's. The aggregate then makes the new
 * address unverified, and a code asked for before it no longer works.
 */
export class ChangeEmailCommandHandler extends CommandHandler<ChangeEmailCommandEvent> {
  constructor(private readonly accounts: IAccounts) {
    super();
  }

  async execute({ payload }: ChangeEmailCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Accounts');
    if (by.isFailure()) return by;
    const person = refuseDelegated(context);
    if (person.isFailure()) return person;

    const email = Email.create(payload.email);
    if (email.isFailure()) return email;

    const account = await this.accounts.findById(by.data.value);
    if (!account) return Result.fail(new NotFoundException('Accounts', 'Account not found'));

    const holder = await this.accounts.findByEmail(email.data);
    if (holder && holder._id.value !== account._id.value) {
      return Result.fail(new EmailAlreadyUsed(email.data.value));
    }

    const changed = account.changeEmail({ email: email.data });
    if (changed.isFailure()) return changed;

    const saved = await this.accounts.save(account);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(account, context);
    return Result.ok();
  }
}
