import { DonationPayment } from '@Contexts/Payments/Domain/DonationPayment/DonationPayment';
import {
  DonationPaymentFailedEvent,
  DonationPaymentStartedEvent,
  DonationPaymentSucceededEvent,
} from '@Contexts/Payments/Domain/DonationPayment/DonationPaymentEvents';

function requested(amount = 500) {
  const made = DonationPayment.request({ donationId: 'donation-1', amount });
  if (made.isFailure()) throw made.error;
  return made.data;
}

describe('DonationPayment', () => {
  it('refuses an amount that is not a whole number of cents above zero', () => {
    expect(DonationPayment.request({ donationId: 'd', amount: 0 }).isFailure()).toBe(true);
    expect(DonationPayment.request({ donationId: 'd', amount: 12.5 }).isFailure()).toBe(true);
  });

  it('is asked of the provider under the donation key, and starts once', () => {
    const donation = requested();
    expect(donation.providerIdempotencyKey).toBe('donation-payment:donation-1');

    donation.beginAtProvider({ id: 'pay_1', payUrl: 'https://pay.example/1' });
    expect(donation.status).toBe('started');
    expect(donation.payUrl).toBe('https://pay.example/1');
    expect(donation.pullDomainEvents().some(e => e.name === 'DonationPaymentStartedEvent')).toBe(true);

    donation.beginAtProvider({ id: 'pay_2', payUrl: 'https://pay.example/2' });
    expect(donation.providerPaymentId).toBe('pay_1');
  });

  it('is paid once, with the fee, and a repeated success changes nothing', () => {
    const donation = requested();
    donation.beginAtProvider({ id: 'pay_1', payUrl: 'https://pay.example/1' });

    expect(donation.providerSucceeded({ amount: 500, fee: 15 }).isFailure()).toBe(false);
    expect(donation.status).toBe('paid');
    expect(donation.fee).toBe(15);

    donation.providerSucceeded({ amount: 500, fee: 15 });
    const succeeded = donation.pullDomainEvents().filter(e => e.name === 'DonationPaymentSucceededEvent');
    expect(succeeded).toHaveLength(1);
  });

  it('refuses a success for another amount than the donation asked', () => {
    const donation = requested(500);
    donation.beginAtProvider({ id: 'pay_1', payUrl: 'https://pay.example/1' });
    expect(donation.providerSucceeded({ amount: 400, fee: 0 }).isFailure()).toBe(true);
    expect(donation.status).toBe('started');
  });

  it('fails once, and a paid donation stays paid', () => {
    const failed = requested();
    failed.beginAtProvider({ id: 'pay_1', payUrl: 'https://pay.example/1' });
    failed.providerFailed('card_declined');
    failed.providerFailed('card_declined');
    expect(failed.status).toBe('failed');
    expect(failed.pullDomainEvents().filter(e => e.name === 'DonationPaymentFailedEvent')).toHaveLength(1);

    const paid = requested();
    paid.beginAtProvider({ id: 'pay_2', payUrl: 'https://pay.example/2' });
    paid.providerSucceeded({ amount: 500, fee: 0 });
    paid.providerFailed('late');
    expect(paid.status).toBe('paid');
  });
});
