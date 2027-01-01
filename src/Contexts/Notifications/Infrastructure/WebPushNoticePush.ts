import webpush from 'web-push';

import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { INoticePush } from '@Contexts/Notifications/Application/Ports/INoticePush';
import { NoticeToSend } from '@Contexts/Notifications/Application/Ports/INoticeService';
import { PushKeyView } from '@Contexts/Notifications/Domain/PushSubscription/ReadModels';
import { IPushKeyQueries } from '@Contexts/Notifications/Domain/PushSubscription/Ports/IPushKeyQueries';
import { frenchTypography } from '@Contexts/Notifications/Infrastructure/FrenchTypography';
import { awaitsPayment } from '@Contexts/Notifications/Domain/Notice/DTOs';
import { deadline, payWithin, recipientOf, stayDays } from '@Contexts/Notifications/Infrastructure/NoticeEmails';
import { hostBookingsPath } from './hostBookingsPath';

/** The VAPID key pair the pushes are signed with, and who sends them (a `mailto:` or an https address), from the configuration. */
export interface VapidKeys {
  publicKey: string;
  privateKey: string;
  subject: string;
}

/** What a device shows: a title, a line, the page a tap opens, and a tag under which a repeat replaces the first (ADR 129). */
export interface PushMessage {
  title: string;
  body: string;
  url: string;
  tag: string;
}

/** Sends one encrypted push to one device; answers the push service's status. A test gives its own. */
export type PushSender = (
  device: { endpoint: string; keys: { p256dh: string; auth: string } },
  payload: string,
) => Promise<number>;

/** The kinds pushed: those a person acts on at once. The others stay email only. */
const PUSHED = new Set([
  'message',
  'team-message',
  'booking-requested',
  'booking-confirmed',
  'booking-lapsed',
  'payment-reminder',
  'booking-cancelled',
  'host-booking-cancelled',
  'outside-calendar-stopped',
  'outside-calendar-answering',
  'bank-details-changed',
  'guide-voiced',
  'visit-reminder',
]);

/** A day: a push the device has not fetched by then is dropped by the push service; the email still says it. */
const TTL_SECONDS = 86_400;

/**
 * Words a notice as a push, in the language it was owed in, with the page of the site where the person acts on it, as its email does
 * (`NoticeEmails`). It says what happened and never more than the notice: a message's text is not on the lock screen. Null for a kind
 * that is not pushed.
 */
export function pushMessageOf(notice: NoticeToSend, site: string): PushMessage | null {
  const message = pushWordsOf(notice, site);
  if (!message || !notice.lang.toLowerCase().startsWith('fr')) return message;
  return { ...message, title: frenchTypography(message.title), body: frenchTypography(message.body) };
}

/** The push's words as they are written, before French typography holds their signs to their words. */
function pushWordsOf(notice: NoticeToSend, site: string): PushMessage | null {
  if (!PUSHED.has(notice.kind)) return null;
  const fr = notice.lang.toLowerCase().startsWith('fr');
  const root = site.replace(/\/+$/, '');
  const page = (path: string) => `${root}${fr ? '' : '/en'}/${path}`;
  const tag = notice.id;

  switch (notice.kind) {
    case 'message':
      return {
        title: fr ? 'Nouveau message' : 'New message',
        body: fr ? 'Vous avez reçu un nouveau message sur Akoste.' : 'You have a new message on Akoste.',
        url: page(`messages/#${encodeURIComponent(notice.conversationId)}`),
        tag: `conversation-${notice.conversationId}`,
      };
    case 'team-message':
      return {
        title: fr ? 'Message à l’équipe' : 'Message to the team',
        body: fr ? 'Un compte a écrit à l’équipe Akoste.' : 'An account wrote to the Akoste team.',
        url: page(`messages/#inbox-${encodeURIComponent(notice.conversationId)}`),
        tag: `team-conversation-${notice.conversationId}`,
      };
    case 'booking-requested':
      return {
        title: fr ? 'Demande de réservation' : 'Booking request',
        body: fr
          ? 'Un voyageur demande à réserver votre logement. Répondez avant que la demande expire.'
          : 'A traveller asks to book your place. Answer before the request expires.',
        url: page(`request/#${encodeURIComponent(notice.bookingId)}`),
        tag,
      };
    case 'booking-confirmed': {
      // A stay that owes a payment is booked, not confirmed: it awaits its payment (the payment-deadline storm, ADR 165).
      if (awaitsPayment(notice)) {
        const by = notice.dueBy ? deadline(notice.dueBy, notice.timeZone ?? null, notice.lang) : null;
        const within =
          typeof notice.payWithinMinutes === 'number' ? payWithin(notice.payWithinMinutes, notice.lang) : null;
        const until = by
          ? fr
            ? ` Le voyageur a jusqu'au ${by} pour le payer.`
            : ` The traveller has until ${by} to pay for it.`
          : within
            ? fr
              ? ` Le voyageur a ${within} pour le payer.`
              : ` The traveller has ${within} to pay for it.`
            : '';
        return {
          title: fr ? 'Nouvelle réservation – en attente de paiement' : 'New booking – awaiting payment',
          body: fr
            ? `Un séjour vient d'être réservé dans votre logement ; il n'est pas encore payé.${until}`
            : `A stay was just booked at your place; it is not paid yet.${until}`,
          url: page(hostBookingsPath(notice)),
          tag,
        };
      }
      return {
        title: fr ? 'Réservation confirmée' : 'Booking confirmed',
        body: fr ? "Un séjour vient d'être réservé dans votre logement." : 'A stay was just booked at your place.',
        url: page(hostBookingsPath(notice)),
        tag,
      };
    }
    case 'booking-lapsed':
      return {
        title: fr ? 'Réservation caduque' : 'Booking lapsed',
        body: fr
          ? "Le voyageur n'a pas payé à temps : la réservation est caduque et ses nuits sont de nouveau libres."
          : 'The traveller did not pay in time: the booking lapsed and its nights are free again.',
        url: page(hostBookingsPath(notice)),
        tag,
      };
    case 'payment-reminder': {
      const within = payWithin(notice.payWithinMinutes, notice.lang);
      return {
        title: fr ? 'Payez votre séjour' : 'Pay for your stay',
        body: fr
          ? `Plus que ${within} pour payer votre réservation, sinon elle devient caduque.`
          : `${within} left to pay for your booking, or it lapses.`.replace(/^./, c => c.toUpperCase()),
        url: page(`bookings/#${encodeURIComponent(notice.bookingId)}`),
        tag,
      };
    }
    case 'booking-cancelled': {
      const days = stayDays(notice.checkIn, notice.checkOut, notice.lang);
      const byHost = notice.by === 'host';
      return {
        title: fr ? 'Réservation annulée' : 'Booking cancelled',
        body: fr
          ? `Votre séjour${days ? ` ${days}` : ''} a été annulé ${byHost ? 'par votre hôte' : 'par Akoste'}. ` +
            (byHost
              ? 'Ce que vous avez payé vous sera remboursé en totalité.'
              : 'Ce qui vous est dû vous sera remboursé.')
          : `Your stay${days ? ` ${days}` : ''} was cancelled ${byHost ? 'by your host' : 'by Akoste'}. ` +
            (byHost ? 'What you paid will be refunded in full.' : 'What you are owed will be refunded.'),
        url: page(`bookings/#${encodeURIComponent(notice.bookingId)}`),
        tag,
      };
    }
    case 'host-booking-cancelled': {
      const days = stayDays(notice.checkIn, notice.checkOut, notice.lang);
      const byTraveller = notice.by === 'traveller';
      return {
        title: fr ? 'Séjour annulé' : 'Stay cancelled',
        body: fr
          ? `${byTraveller ? 'Le voyageur a annulé son séjour' : 'Akoste a annulé le séjour'}${days ? ` ${days}` : ''} : ` +
            'ses nuits sont de nouveau libres.'
          : `${byTraveller ? 'The traveller cancelled their stay' : 'Akoste cancelled the stay'}${days ? ` ${days}` : ''}: ` +
            'its nights are free again.',
        url: page(hostBookingsPath(notice)),
        tag,
      };
    }
    // An outside calendar's health (the calendar-sync-health storm): nights booked elsewhere are not blocked while it is silent.
    case 'outside-calendar-stopped':
      return {
        title: fr ? 'Calendrier lié injoignable' : 'Linked calendar not answering',
        body: fr
          ? 'Un calendrier que suit votre logement ne répond plus : les nuits réservées ailleurs ne sont plus bloquées ici.'
          : 'A calendar your place follows stopped answering: nights booked elsewhere are no longer blocked here.',
        url: page(`host/#${encodeURIComponent(notice.listingId)}`),
        tag: `outside-calendar-${notice.listingId}`,
      };
    case 'outside-calendar-answering':
      return {
        title: fr ? 'Calendrier lié rétabli' : 'Linked calendar answers again',
        body: fr
          ? 'Le calendrier que suit votre logement répond de nouveau.'
          : 'The calendar your place follows answers again.',
        url: page(`host/#${encodeURIComponent(notice.listingId)}`),
        tag: `outside-calendar-${notice.listingId}`,
      };
    // A guide told in full by the server's voice (ADR 241): the page where it plays.
    case 'guide-voiced':
      return {
        title: fr ? 'La voix du guide est prête' : 'The guide’s voice is ready',
        body: fr
          ? `« ${notice.title} » se joue maintenant avec la voix d’Akoste.`
          : `“${notice.title}” now plays with Akoste’s voice.`,
        // A guide of an agenda entry (ADR 243) plays on « Aujourd'hui » with no trip named.
        url: page(notice.tripId ? `today/#${encodeURIComponent(notice.tripId)}` : 'today/'),
        tag: `guide-voiced-${notice.guideId}`,
      };
    // A reminder before a visit the member asked for (the storm visit-reminder-push): its title, how soon, its hour and its place.
    case 'visit-reminder': {
      const soon = notice.minutes === 60 ? '1 h' : `${notice.minutes} min`;
      const where = notice.place ? ` · ${notice.place}` : '';
      return {
        title: fr ? `${notice.title} dans ${soon}` : `${notice.title} in ${soon}`,
        body: fr ? `À ${notice.time}${where}` : `At ${notice.time}${where}`,
        url: page(`today/#${encodeURIComponent(notice.tripId)}`),
        tag: `visit-reminder-${notice.visitId}`,
      };
    }
    // A change of IBAN (ADR 156): a host who did not make it must hear it before travellers pay to it.
    case 'bank-details-changed':
      return {
        title: fr ? 'IBAN changé' : 'IBAN changed',
        body: fr
          ? `L'IBAN sur lequel les voyageurs vous paient se termine maintenant par ${notice.ibanEnding}. Si ce n'est pas vous, écrivez au support.`
          : `The IBAN travellers pay you on now ends in ${notice.ibanEnding}. If it was not you, write to support.`,
        url: page('support/'),
        tag,
      };
    default:
      return null;
  }
}

type DeviceRow = { id: string; endpoint: string; p256dh: string; auth: string };

/**
 * The push channel over the Web Push protocol (RFC 8030, VAPID, RFC 8291 encryption), with the `web-push` library (ADR 129). It reads
 * the devices that stand for the recipient from the subscriptions' own table, and pushes to each; a device whose push service answers
 * 404 or 410 no longer exists, and its subscription is answered as expired. Any other failure is let go: the email carries the notice.
 */
export class WebPushNoticePush implements INoticePush, IPushKeyQueries {
  readonly #send: PushSender;

  constructor(
    private readonly database: PostgresDatabase,
    private readonly keys: VapidKeys,
    private readonly site: string,
    send?: PushSender,
  ) {
    this.#send =
      send ??
      (async (device, payload) => {
        try {
          const answer = await webpush.sendNotification(device, payload, {
            TTL: TTL_SECONDS,
            vapidDetails: { subject: keys.subject, publicKey: keys.publicKey, privateKey: keys.privateKey },
            urgency: 'high',
          });
          return answer.statusCode;
        } catch (error) {
          const status = (error as { statusCode?: unknown }).statusCode;
          return typeof status === 'number' ? status : 0;
        }
      });
  }

  async pushKey(): Promise<PushKeyView> {
    return { publicKey: this.keys.publicKey };
  }

  async push(notice: NoticeToSend): Promise<{ expired: string[] }> {
    const message = pushMessageOf(notice, this.site);
    if (!message) return { expired: [] };

    const devices = await this.database.all<DeviceRow>(
      'SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE account_id = ? AND ended_at IS NULL',
      recipientOf(notice).accountId,
    );
    const payload = JSON.stringify(message);
    const answers = await Promise.all(
      devices.map(async device => ({
        id: device.id,
        status: await this.#send(
          { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
          payload,
        ),
      })),
    );
    return { expired: answers.filter(a => a.status === 404 || a.status === 410).map(a => a.id) };
  }
}

/** Without VAPID keys Akoste pushes nothing, and says so to the page that asks for the key. */
export class NoPushKey implements IPushKeyQueries {
  async pushKey(): Promise<PushKeyView> {
    return { publicKey: null };
  }
}
