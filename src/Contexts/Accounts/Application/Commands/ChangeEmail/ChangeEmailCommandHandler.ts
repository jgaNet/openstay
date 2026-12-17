import { CommandHandler, ExecutionContext, IOperation } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Email } from '@SharedKernel/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { refuseDelegated } from '@Contexts/Accounts/Application/PersonOnly';
import { KeptRefusal, refusedOnceKept } from '@Contexts/Accounts/Application/KeptRefusal';

import { IAccounts } from '@Contexts/Accounts/Application/Ports/IAccounts';
import { IPasswordHasher } from '@Contexts/Accounts/Application/Ports/IPasswordHasher';
import { ITwoFactorCodes } from '@Contexts/Accounts/Application/Ports/ITwoFactorCodes';
import { Account } from '@Contexts/Accounts/Domain/Account/Account';
import { AdministratorEmailReserved, EmailAlreadyUsed } from '@Contexts/Accounts/Domain/Account/AccountExceptions';
import { Administrators } from '@Contexts/Accounts/Domain/Account/Administrators';
import { stepAt } from '@Contexts/Accounts/Domain/Account/TwoFactor';

import { ChangeEmailCommandEvent } from './ChangeEmailCommandEvent';

/** What a change of email answers: the account and the epoch its sessions are at now, for the transport to issue the new token. */
export interface EmailChanged {
  accountId: string;
  sessionEpoch: number;
}

/**
 * The caller changes its email (request 76). The address must look like one, which the value object decides (the case of it does
 * not count), and no other account may use it: the account's own address is no other account's. An administrator's address
 * (ADMIN_EMAILS) is taken by no account this way (ADR 155). The person proves it is them, with the password checked here against
 * the hash and, with two-factor sign-in on, a code; the aggregate decides, counts a wrong proof and refuses once too many were given.
 * A counted refusal is saved before it is answered (see `handle()`). The new address is unverified, a code asked for before no longer
 * works, every session ends, and the old address is told.
 */
export class ChangeEmailCommandHandler extends CommandHandler<ChangeEmailCommandEvent> {
  constructor(
    private readonly accounts: IAccounts,
    private readonly administrators: Administrators,
    private readonly hasher: IPasswordHasher,
    private readonly codes: ITwoFactorCodes,
    private readonly clock: () => Date,
    private readonly machineClock: () => Date,
  ) {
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

    const changed = account.changeEmail({
      email: email.data,
      passwordMatches: await this.hasher.verify(payload.password, account.passwordHash),
      code: payload.code,
      recoveryCode: payload.recoveryCode,
      at: this.clock(),
      currentStep: stepAt(this.machineClock()),
      codeAt: (secret, step) => this.codes.codeAt(secret, step),
    });
    if (changed.isFailure()) {
      if (!Account.isCountedProof(changed.error)) return changed;
      const saved = await this.accounts.save(account);
      return saved.isFailure() ? saved : Result.ok(new KeptRefusal(changed.error));
    }

    // Proved: only now is it said whether the address is free, so a token alone learns nothing of who signed up (ADR 155).
    if (this.administrators.includes(email.data.value)) return Result.fail(new AdministratorEmailReserved());
    const holder = await this.accounts.findByEmail(email.data);
    if (holder && holder._id.value !== account._id.value) {
      return Result.fail(new EmailAlreadyUsed(email.data.value));
    }

    const saved = await this.accounts.save(account);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(account, context);
    const answer: EmailChanged = { accountId: account._id.value, sessionEpoch: account.sessionEpoch };
    return Result.ok(answer);
  }

  /** A counted wrong proof was saved with the account: the operation is refused by its rule all the same. */
  async handle(operation: IOperation<ChangeEmailCommandEvent>): Promise<IOperation<ChangeEmailCommandEvent>> {
    return refusedOnceKept(operation, await super.handle(operation));
  }
}
