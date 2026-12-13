import {
  DirectCosts,
  PaymentCostsFigures,
  ProviderLine,
} from '@Contexts/Payments/Domain/PaymentCosts/PaymentCostsReadModels';

/**
 * A month's payment costs from what the ledgers say for it (feature 83). A booking's fee is borne by its host, or by its traveller when the booking carries a card fee line (feature 90), a donation's by Port Ouvert,
 * and `fees` is the two together. A kind with no payment in the month is absent from `lines` and counts zero.
 */
export function paymentCostsOf(
  month: string,
  lines: ProviderLine[],
  direct: Omit<DirectCosts, 'fees'>,
): PaymentCostsFigures {
  const feesOf = (kind: ProviderLine['kind']) => lines.find(line => line.kind === kind)?.fees ?? 0;
  const bookingFees = feesOf('booking');
  const boreByTraveller = lines.find(line => line.kind === 'booking')?.feesBorneByTraveller ?? 0;
  const boreByHost = bookingFees - boreByTraveller;
  const boreByOpenStay = feesOf('donation');

  return {
    month,
    provider: {
      payments: lines.reduce((total, line) => total + line.payments, 0),
      amount: lines.reduce((total, line) => total + line.amount, 0),
      fees: boreByHost + boreByOpenStay + boreByTraveller,
      boreByHost,
      boreByOpenStay,
      boreByTraveller,
    },
    direct: { payments: direct.payments, amount: direct.amount, fees: 0 },
  };
}
