import { useEffect } from 'preact/hooks';

import { akosteView, type Kit, type ViewProps, type ViewTexts } from '@web/view/bridge';
import { Toolbar } from '@web/view/Toolbar';
import { Badge } from '@web/components/atoms/Badge';
import { PriceTable, type PriceLine } from '@web/components/molecules/PriceTable';
import { StayFacts } from '@web/components/molecules/StayFacts';
import { calendarDay, instant } from '@web/lib/dates';

/**
 * Akoste's booking summary, an MCP Apps view (ADR 135, ADR 232): a quote (show_quote) or a booking (show_booking) as its reader may
 * read it — the stay, each night's price, the lines and the total in the listing's currency, the cancellation policy and the house
 * rules; for a quote, until when it holds; for a booking, its status, its payment and what cancelling it now would refund the
 * reader. Presentation only: every figure is the one Akoste answered, the view computes no price, judges no deadline and decides no
 * rule. It reads again only through the host, and it books, pays and cancels nothing: the person's request is sent in the
 * conversation (ui/message), and the model asks for their approval on Akoste's page (ADR 100).
 */
interface Words extends ViewTexts {
  quote: string;
  booking: string;
  stay: string;
  checkIn: string;
  checkOut: string;
  nights: (n: number) => string;
  guests: (n: number, children?: number) => string;
  from: (time: string) => string;
  before: (time: string) => string;
  price: string;
  line: string;
  amount: string;
  labels: Record<string, string>;
  forExternal: string;
  total: string;
  about: string;
  perNight: string;
  night: (date: string) => string;
  code: (code: string) => string;
  validUntil: (when: string) => string;
  expiresAt: (when: string) => string;
  status: Record<string, string>;
  payment: string;
  paymentStatus: Record<string, string>;
  verified: string;
  notVerified: string;
  disputed: string;
  dueBy: (when: string) => string;
  refunded: (amount: string) => string;
  transfer: Record<string, string>;
  cancellation: string;
  policy: Record<string, string>;
  policyLabel: string;
  cancelledBy: Record<string, string>;
  cancelledOn: (by: string, when: string) => string;
  refundable: (amount: string) => string;
  refundNow: (amount: string, by: string) => string;
  rules: string;
  pets: (allowed: boolean) => string;
  smoking: (allowed: boolean) => string;
  events: (allowed: boolean) => string;
  approval: string;
  book: string;
  pay: string;
  cancel: string;
  seeListing: string;
  ask: {
    book: (from: string, to: string) => string;
    pay: (from: string, to: string) => string;
    cancel: (from: string, to: string) => string;
    listing: string;
  };
  asked: string;
  notAsked: string;
}

/** A quote or a booking, as the view is given it (the approval's digest and the other party's contact are left out). */
interface Summary {
  id: string;
  listingId: string;
  checkIn: string;
  checkOut: string;
  nights?: number;
  guests: number;
  children?: number;
  lines: PriceLine[];
  nightlyPrices?: { date: string; price: number }[];
  total: number;
  currency: string;
  indicative?: { currency: string; total: number } | null;
  code?: string | null;
  cancellationPolicy: string;
  houseRules?: { pets: boolean; smoking: boolean; events: boolean; checkInFrom: string; checkOutBefore: string } | null;
  validUntil?: string;
  status?: string;
  expiresAt?: string;
  payment?: {
    status: string;
    amount: number;
    verified?: boolean;
    disputed?: boolean;
    dueBy?: string | null;
    refunded?: number;
    transfer?: { status: string } | null;
  } | null;
  cancellation?: { by: string; at: string; refundable: number } | null;
  cancellationNow?: { by: string; refundable: number } | null;
}

const TEXTS: { fr: Words; en: Words } = {
  fr: {
    loading: 'Chargement…',
    refreshing: 'Actualisation…',
    refresh: 'Actualiser',
    refreshed: 'Récapitulatif actualisé.',
    fullscreen: 'Plein écran',
    exitFullscreen: 'Quitter le plein écran',
    refused: 'Akoste a refusé cette lecture',
    failed: 'La lecture n’a pas abouti.',
    cancelled: 'La lecture a été annulée.',
    colon: ' : ',
    quote: 'Devis',
    booking: 'Réservation',
    stay: 'Séjour',
    checkIn: 'Arrivée',
    checkOut: 'Départ',
    nights: n => `${n} nuit${n > 1 ? 's' : ''}`,
    guests: (n, children) =>
      `${n} voyageur${n > 1 ? 's' : ''}${children ? `, dont ${children} enfant${children > 1 ? 's' : ''}` : ''}`,
    from: time => `à partir de ${time}`,
    before: time => `avant ${time}`,
    price: 'Prix',
    line: 'Ligne',
    amount: 'Montant',
    labels: {
      Nights: 'Nuits',
      'Extra guests': 'Voyageurs supplémentaires',
      'Weekly discount': 'Réduction à la semaine',
      'Monthly discount': 'Réduction au mois',
      'Last-minute discount': 'Réduction de dernière minute',
      'Promotion code': 'Code promotionnel',
      'Cleaning fee': 'Ménage',
      'Tourist tax': 'Taxe de séjour',
      'Platform share': 'Part d’Akoste',
      cardFee: 'Frais de carte',
    },
    forExternal: 'pour un tiers',
    total: 'Total',
    about: 'environ',
    perNight: 'Prix de chaque nuit',
    night: date => `Nuit du ${date}`,
    code: code => `Code promotionnel ${code} appliqué`,
    validUntil: when => `Prix garanti jusqu’au ${when}.`,
    expiresAt: when => `L’hôte répond avant le ${when}.`,
    status: {
      requested: 'Demande en attente de l’hôte',
      confirmed: 'Confirmée',
      declined: 'Refusée par l’hôte',
      expired: 'Expirée sans réponse',
      cancelled: 'Annulée',
      lapsed: 'Annulée faute de paiement',
      withdrawn: 'Demande retirée',
    },
    payment: 'Paiement',
    paymentStatus: {
      due: 'À payer',
      pending: 'Paiement en cours',
      requires_action: 'Action requise auprès de la banque',
      paid: 'Payée',
      declared: 'Payée directement à l’hôte (déclaré)',
    },
    verified: 'Confirmé par le prestataire de paiement',
    notVerified: 'Non vérifié par le prestataire de paiement',
    disputed: 'Contesté auprès de la banque : le versement à l’hôte est suspendu',
    dueBy: when => `À régler avant le ${when}`,
    refunded: amount => `Déjà remboursé : ${amount}`,
    transfer: {
      'proof-sent': 'Preuve de virement envoyée, en vérification',
      'confirmed-by-host': 'Virement confirmé par l’hôte',
      contested: 'Virement contesté par l’hôte',
      unconfirmed: 'Virement non confirmé à temps',
    },
    cancellation: 'Annulation',
    policy: { flexible: 'Flexible', moderate: 'Modérée', strict: 'Stricte' },
    policyLabel: 'Conditions',
    cancelledBy: { traveller: 'par le voyageur', host: 'par l’hôte', platform: 'par Akoste' },
    cancelledOn: (by, when) => `Annulée ${by} le ${when}`,
    refundable: amount => `Remboursable : ${amount}`,
    refundNow: (amount, by) =>
      by === 'host'
        ? `Si vous annulez maintenant, le voyageur serait remboursé de ${amount}.`
        : `Si vous annulez maintenant, vous seriez remboursé de ${amount}.`,
    rules: 'Règlement intérieur',
    pets: allowed => (allowed ? 'Animaux acceptés' : 'Animaux non acceptés'),
    smoking: allowed => (allowed ? 'Fumeurs acceptés' : 'Non fumeur'),
    events: allowed => (allowed ? 'Fêtes autorisées' : 'Pas de fêtes'),
    approval: 'Réserver, payer ou annuler se confirme toujours sur la page d’approbation d’Akoste.',
    book: 'Réserver ce séjour',
    pay: 'Payer la réservation',
    cancel: 'Annuler la réservation',
    seeListing: 'Voir l’annonce',
    ask: {
      book: (from, to) => `Je veux réserver ce séjour, du ${from} au ${to}.`,
      pay: (from, to) => `Je veux payer ma réservation du ${from} au ${to}.`,
      cancel: (from, to) => `Je veux annuler ma réservation du ${from} au ${to}.`,
      listing: 'Montre-moi l’aperçu de l’annonce de ce séjour.',
    },
    asked: 'Demande envoyée dans la conversation.',
    notAsked: 'L’hôte de la conversation n’a pas transmis la demande.',
  },
  en: {
    loading: 'Loading…',
    refreshing: 'Refreshing…',
    refresh: 'Refresh',
    refreshed: 'Summary refreshed.',
    fullscreen: 'Full screen',
    exitFullscreen: 'Exit full screen',
    refused: 'Akoste refused this read',
    failed: 'The read did not complete.',
    cancelled: 'The read was cancelled.',
    colon: ': ',
    quote: 'Quote',
    booking: 'Booking',
    stay: 'Stay',
    checkIn: 'Check-in',
    checkOut: 'Check-out',
    nights: n => `${n} night${n > 1 ? 's' : ''}`,
    guests: (n, children) =>
      `${n} guest${n > 1 ? 's' : ''}${children ? `, ${children} of them child${children > 1 ? 'ren' : ''}` : ''}`,
    from: time => `from ${time}`,
    before: time => `before ${time}`,
    price: 'Price',
    line: 'Line',
    amount: 'Amount',
    labels: {
      Nights: 'Nights',
      'Extra guests': 'Extra guests',
      'Weekly discount': 'Weekly discount',
      'Monthly discount': 'Monthly discount',
      'Last-minute discount': 'Last-minute discount',
      'Promotion code': 'Promotion code',
      'Cleaning fee': 'Cleaning fee',
      'Tourist tax': 'Tourist tax',
      'Platform share': 'Akoste’s share',
      cardFee: 'Card fee',
    },
    forExternal: 'for a third party',
    total: 'Total',
    about: 'about',
    perNight: 'Price of each night',
    night: date => `Night of ${date}`,
    code: code => `Promotion code ${code} applied`,
    validUntil: when => `Price held until ${when}.`,
    expiresAt: when => `The host answers before ${when}.`,
    status: {
      requested: 'Request waiting for the host',
      confirmed: 'Confirmed',
      declined: 'Declined by the host',
      expired: 'Expired unanswered',
      cancelled: 'Cancelled',
      lapsed: 'Cancelled, not paid in time',
      withdrawn: 'Request withdrawn',
    },
    payment: 'Payment',
    paymentStatus: {
      due: 'Due',
      pending: 'Payment under way',
      requires_action: 'Action needed at the bank',
      paid: 'Paid',
      declared: 'Paid directly to the host (declared)',
    },
    verified: 'Confirmed by the payment provider',
    notVerified: 'Not verified by the payment provider',
    disputed: 'Disputed at the bank: the host’s payout is on hold',
    dueBy: when => `Due by ${when}`,
    refunded: amount => `Refunded so far: ${amount}`,
    transfer: {
      'proof-sent': 'Proof of transfer sent, being checked',
      'confirmed-by-host': 'Transfer confirmed by the host',
      contested: 'Transfer contested by the host',
      unconfirmed: 'Transfer not confirmed in time',
    },
    cancellation: 'Cancellation',
    policy: { flexible: 'Flexible', moderate: 'Moderate', strict: 'Strict' },
    policyLabel: 'Terms',
    cancelledBy: { traveller: 'by the traveller', host: 'by the host', platform: 'by Akoste' },
    cancelledOn: (by, when) => `Cancelled ${by} on ${when}`,
    refundable: amount => `Refundable: ${amount}`,
    refundNow: (amount, by) =>
      by === 'host'
        ? `If you cancel now, the traveller would be refunded ${amount}.`
        : `If you cancel now, you would be refunded ${amount}.`,
    rules: 'House rules',
    pets: allowed => (allowed ? 'Pets allowed' : 'No pets'),
    smoking: allowed => (allowed ? 'Smoking allowed' : 'No smoking'),
    events: allowed => (allowed ? 'Events allowed' : 'No events'),
    approval: 'Booking, paying or cancelling is always confirmed on Akoste’s approval page.',
    book: 'Book this stay',
    pay: 'Pay the booking',
    cancel: 'Cancel the booking',
    seeListing: 'See the listing',
    ask: {
      book: (from, to) => `I want to book this stay, from ${from} to ${to}.`,
      pay: (from, to) => `I want to pay my booking from ${from} to ${to}.`,
      cancel: (from, to) => `I want to cancel my booking from ${from} to ${to}.`,
      listing: 'Show me the preview of this stay’s listing.',
    },
    asked: 'Request sent in the conversation.',
    notAsked: 'The conversation’s host did not pass the request on.',
  },
};

/** A booking has a status; a quote has none. */
const isBooking = (summary: Summary) => typeof summary.status === 'string';

function BookingSummary({ data: summary, kit, refreshed }: ViewProps<Summary, Words>) {
  const { t } = kit;
  const lang = document.documentElement.lang || 'fr';
  const day = (date: string) => calendarDay(date, lang);
  const when = (moment: string) => instant(moment, lang);
  const amount = (minor: number) => kit.money(minor, summary.currency);
  const booking = isBooking(summary);
  const nights = Array.isArray(summary.nightlyPrices) ? summary.nightlyPrices : [];
  const lines = Array.isArray(summary.lines) ? summary.lines : [];
  const ask = async (text: string, context: Record<string, unknown>) =>
    kit.status((await kit.message(text, context)) ? t.asked : t.notAsked);
  const stay = (words: (from: string, to: string) => string) => words(day(summary.checkIn), day(summary.checkOut));
  const rules = summary.houseRules;
  const payment = booking ? summary.payment : null;
  const live = summary.status === 'requested' || summary.status === 'confirmed';

  useEffect(() => {
    if (refreshed) kit.status(t.refreshed!);
  }, [summary]);

  const action = (name: string, text: string, onClick: () => void) => (
    <button type="button" data-action={name} onClick={onClick}>
      {text}
    </button>
  );
  const actions = booking
    ? [
        summary.status === 'confirmed' &&
        payment &&
        payment.status === 'due' &&
        summary.cancellationNow?.by === 'traveller'
          ? action('pay', t.pay, () => void ask(stay(t.ask.pay), { bookingId: summary.id }))
          : null,
        live ? action('cancel', t.cancel, () => void ask(stay(t.ask.cancel), { bookingId: summary.id })) : null,
      ]
    : [action('book', t.book, () => void ask(stay(t.ask.book), { quoteId: summary.id }))];

  return (
    <>
      <h1>{booking ? t.booking : t.quote}</h1>
      {booking ? (
        <div class="row">
          <Badge
            status={
              summary.status === 'confirmed' ? 'published' : summary.status === 'requested' ? 'draft' : summary.status!
            }
          >
            {t.status[summary.status!] || summary.status}
          </Badge>
          {payment ? (
            <Badge
              status={payment.disputed ? 'disputed' : payment.status === 'paid' ? 'published' : 'draft'}
              data-payment={payment.status}
            >
              {t.paymentStatus[payment.status] || payment.status}
            </Badge>
          ) : null}
        </div>
      ) : null}
      <StayFacts
        label={t.stay}
        facts={[
          { term: t.checkIn, value: day(summary.checkIn), notes: [rules ? t.from(rules.checkInFrom) : null] },
          { term: t.checkOut, value: day(summary.checkOut), notes: [rules ? t.before(rules.checkOutBefore) : null] },
          {
            term: t.stay,
            value: t.nights(summary.nights ?? nights.length),
            notes: [t.guests(summary.guests, summary.children)],
          },
        ]}
      />
      <h2>{t.price}</h2>
      <PriceTable
        lines={lines}
        total={summary.total}
        money={amount}
        label={label => (Object.hasOwn(t.labels, label) ? t.labels[label] : label)}
        indicative={
          summary.indicative && summary.indicative.currency !== summary.currency
            ? `${t.about} ${kit.money(summary.indicative.total, summary.indicative.currency)}`
            : null
        }
        words={t}
      />
      {summary.code ? <p class="muted">{t.code(summary.code)}</p> : null}
      {nights.length ? (
        <details>
          <summary>{t.perNight}</summary>
          <table>
            <tbody>
              {nights.map(night => (
                <tr key={night.date}>
                  <td>{t.night(day(night.date))}</td>
                  <td class="amount">{amount(night.price)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      ) : null}
      {!booking && summary.validUntil ? (
        <p class="notice" role="note">
          {t.validUntil(when(summary.validUntil))}
        </p>
      ) : null}
      {booking && summary.status === 'requested' && summary.expiresAt ? (
        <p class="notice" role="note">
          {t.expiresAt(when(summary.expiresAt))}
        </p>
      ) : null}
      {payment ? <Payment payment={payment} amount={amount} kit={kit} /> : null}
      <h2>{t.cancellation}</h2>
      <dl class="facts">
        <dt>{t.policyLabel}</dt>
        <dd>{t.policy[summary.cancellationPolicy] || summary.cancellationPolicy}</dd>
      </dl>
      {booking && summary.cancellation ? (
        <p>
          {t.cancelledOn(
            t.cancelledBy[summary.cancellation.by] || summary.cancellation.by,
            when(summary.cancellation.at),
          )}
          {'. '}
          {t.refundable(amount(summary.cancellation.refundable))}
        </p>
      ) : null}
      {booking && summary.cancellationNow && live ? (
        <p id="refund-now">{t.refundNow(amount(summary.cancellationNow.refundable), summary.cancellationNow.by)}</p>
      ) : null}
      {rules ? (
        <details data-keep="rules">
          <summary>{t.rules}</summary>
          <ul>
            <li>{t.pets(rules.pets)}</li>
            <li>{t.smoking(rules.smoking)}</li>
            <li>{t.events(rules.events)}</li>
          </ul>
        </details>
      ) : null}
      <div class="actions">
        {actions}
        {action('listing', t.seeListing, () => void ask(t.ask.listing, { listingId: summary.listingId }))}
      </div>
      {actions.some(Boolean) ? <p class="muted">{t.approval}</p> : null}
      <Toolbar />
    </>
  );
}

/** A booking's payment: where it stands and for how much, whether the provider confirmed it, by when, what is disputed or refunded. */
function Payment({
  payment,
  amount,
  kit,
}: {
  payment: NonNullable<Summary['payment']>;
  amount: (minor: number) => string;
  kit: Kit<Summary, Words>;
}) {
  const { t } = kit;
  const settled = payment.status === 'paid' || payment.status === 'declared';
  const lang = document.documentElement.lang || 'fr';
  return (
    <>
      <h2>{t.payment}</h2>
      <ul class="facts-list">
        <li>{`${t.paymentStatus[payment.status] || payment.status}${t.colon}${amount(payment.amount)}`}</li>
        {settled ? <li class="muted">{payment.verified ? t.verified : t.notVerified}</li> : null}
        {payment.dueBy && !settled ? <li>{t.dueBy(instant(payment.dueBy, lang))}</li> : null}
        {payment.disputed ? <li class="notice warn">{t.disputed}</li> : null}
        {payment.transfer ? <li>{t.transfer[payment.transfer.status] || payment.transfer.status}</li> : null}
        {payment.refunded ? <li>{t.refunded(amount(payment.refunded))}</li> : null}
      </ul>
    </>
  );
}

akosteView<Summary, Words>({
  appName: 'akoste-booking-summary',
  // One view, two tools: a refresh asks the one that answered.
  tool: (summary, input) => ((summary ? isBooking(summary) : Boolean(input.bookingId)) ? 'show_booking' : 'show_quote'),
  texts: TEXTS,
  argsOf: (summary, input) => {
    if (summary)
      return isBooking(summary)
        ? { bookingId: summary.id }
        : { quoteId: summary.id, ...(input.display && { display: input.display }) };
    if (input.bookingId) return { bookingId: input.bookingId };
    if (input.quoteId) return { quoteId: input.quoteId, ...(input.display && { display: input.display }) };
    return null;
  },
  isAnswer: summary => summary && typeof summary.id === 'string' && Array.isArray(summary.lines),
  View: BookingSummary,
});
