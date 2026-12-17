import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { Clock } from '@SharedKernel/Application/Clock';

import { IHosts } from '@Contexts/Payments/Application/Ports/IHosts';
import { IPasswordConfirmations } from '@Contexts/Payments/Application/Ports/IPasswordConfirmations';
import { WrongPassword } from '@Contexts/Payments/Domain/BankDetails/BankDetailsExceptions';
import { BankDetails } from '@Contexts/Payments/Domain/BankDetails/BankDetails';
import { NotAHost } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountExceptions';
import { BankDetailsView, toBankDetailsView } from '@Contexts/Payments/Domain/BankDetails/BankDetailsReadModels';
import { IBankDetailsRepository } from '@Contexts/Payments/Domain/BankDetails/Ports/IBankDetailsRepository';

import { SetBankDetailsCommandEvent } from './SetBankDetailsCommandEvent';

/**
 * Sets the bank details the signed-in host is paid on directly (ADR 72). Only a host has them, and only with their current password
 * (ADR 156): a session alone must not send travellers' money elsewhere. The first time they are created; after that they are replaced,
 * and the host is told of every change of IBAN. The answer is the details that are now kept.
 */
export class SetBankDetailsCommandHandler extends CommandHandler<SetBankDetailsCommandEvent> {
  constructor(
    private readonly bankDetails: IBankDetailsRepository,
    private readonly hosts: IHosts,
    private readonly clock: Clock,
    private readonly passwords: IPasswordConfirmations,
  ) {
    super();
  }

  async execute({ payload }: SetBankDetailsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const hostId = requireSignedIn(context, 'Payments');
    if (hostId.isFailure()) return hostId;

    if (!(await this.hosts.isHost(hostId.data.value))) return Result.fail(new NotAHost());
    if (!(await this.passwords.confirms(hostId.data.value, payload.password))) return Result.fail(new WrongPassword());

    const at = this.clock();
    const existing = await this.bankDetails.findByHost(hostId.data.value);
    let details: BankDetails;
    if (existing) {
      const replaced = existing.replace(payload.iban, payload.holder, at);
      if (replaced.isFailure()) return replaced;
      details = existing;
    } else {
      const created = BankDetails.register(
        { hostId: hostId.data.value, iban: payload.iban, holder: payload.holder },
        at,
      );
      if (created.isFailure()) return created;
      details = created.data;
    }

    const saved = await this.bankDetails.save(details);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(details, context);
    return Result.ok<BankDetailsView>(toBankDetailsView(details));
  }
}
