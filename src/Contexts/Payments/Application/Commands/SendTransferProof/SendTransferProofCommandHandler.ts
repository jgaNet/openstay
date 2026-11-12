import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ITransferProofFiles } from '@Contexts/Payments/Application/Ports/ITransferProofFiles';
import { PaymentNotDue } from '@Contexts/Payments/Domain/Payment/PaymentExceptions';
import { IPaymentRepository } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentRepository';

import { SendTransferProofCommandEvent } from './SendTransferProofCommandEvent';

/**
 * The booking's traveller sends a proof of a direct transfer while its payment is due (feature 73). The payment checks who sends it,
 * that it is the first, the name and the bytes, and reads the type from them; the bytes go to the file store and the proof to the
 * payment, in one transaction, at OpenStay's time. The reaction to `TransferProofSent` tells Booking, which holds the lapse. The answer
 * is the proof's id, type and size.
 */
export class SendTransferProofCommandHandler extends CommandHandler<SendTransferProofCommandEvent> {
  constructor(
    private readonly payments: IPaymentRepository,
    private readonly files: ITransferProofFiles,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: SendTransferProofCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Payments');
    if (by.isFailure()) return by;

    const payment = await this.payments.findByBooking(payload.bookingId);
    if (!payment) return Result.fail(new PaymentNotDue());

    const sent = payment.sendTransferProof(by.data.value, { name: payload.name, bytes: payload.bytes }, this.clock());
    if (sent.isFailure()) return sent;

    const saved = await this.payments.save(payment);
    if (saved.isFailure()) return saved;
    await this.files.put(sent.data.proofId, { type: sent.data.type, bytes: payload.bytes });

    this.publishDomainEvents(payment, context);
    return Result.ok({ id: sent.data.proofId, type: sent.data.type, size: sent.data.size });
  }
}
