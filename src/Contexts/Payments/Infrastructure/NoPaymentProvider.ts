import { IResult, Result } from '@Architecture/Domain';

import {
  IPaymentProvider,
  ProviderAccount,
  ProviderCardCheck,
  ProviderDepositHold,
  ProviderPayment,
  ProviderPayout,
  ProviderPayoutSession,
  ProviderRefund,
  ProviderSubscription,
  ProviderTransaction,
} from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { PaymentProviderNotConfigured } from '@Contexts/Payments/Application/PaymentExceptions';

/** The provider when a server has none (`PAYMENT_PROVIDER_URL` unset): whatever needs it is refused, and the server runs on. */
export class NoPaymentProvider implements IPaymentProvider {
  async openAccount(): Promise<IResult<ProviderAccount>> {
    return Result.fail(new PaymentProviderNotConfigured());
  }

  async onboardingLink(): Promise<IResult<string>> {
    return Result.fail(new PaymentProviderNotConfigured());
  }

  async payoutSession(): Promise<IResult<ProviderPayoutSession>> {
    return Result.fail(new PaymentProviderNotConfigured());
  }

  async createPayment(): Promise<IResult<ProviderPayment>> {
    return Result.fail(new PaymentProviderNotConfigured());
  }

  async createSubscription(): Promise<IResult<ProviderSubscription>> {
    return Result.fail(new PaymentProviderNotConfigured());
  }

  async changeSubscriptionAmount(): Promise<IResult<undefined>> {
    return Result.fail(new PaymentProviderNotConfigured());
  }

  async endSubscription(): Promise<IResult<undefined>> {
    return Result.fail(new PaymentProviderNotConfigured());
  }

  async createCardCheck(): Promise<IResult<ProviderCardCheck>> {
    return Result.fail(new PaymentProviderNotConfigured());
  }

  async holdDeposit(): Promise<IResult<ProviderDepositHold>> {
    return Result.fail(new PaymentProviderNotConfigured());
  }

  async releaseDeposit(): Promise<IResult<undefined>> {
    return Result.fail(new PaymentProviderNotConfigured());
  }

  async captureDeposit(): Promise<IResult<undefined>> {
    return Result.fail(new PaymentProviderNotConfigured());
  }

  async refund(): Promise<IResult<ProviderRefund>> {
    return Result.fail(new PaymentProviderNotConfigured());
  }

  async payout(): Promise<IResult<ProviderPayout>> {
    return Result.fail(new PaymentProviderNotConfigured());
  }

  async fee(): Promise<IResult<number>> {
    return Result.fail(new PaymentProviderNotConfigured());
  }

  async transactions(): Promise<IResult<ProviderTransaction[]>> {
    return Result.fail(new PaymentProviderNotConfigured());
  }
}
