import { NoticeToSend } from '@Contexts/Notifications/Application/Ports/INoticeService';
import { frenchTypography } from '@Contexts/Notifications/Infrastructure/FrenchTypography';
import { pushMessageOf } from '@Contexts/Notifications/Infrastructure/WebPushNoticePush';
import {
  accountSuspensionWords,
  listingReinstatedWords,
  moderationDecidedWords,
} from '@Contexts/Notifications/Infrastructure/ModerationNoticeWords';
import { hostBookingsPath } from './hostBookingsPath';

/** A notification as the inbox words it: a title, a line, and the page of the site where the account acts on it. */
export interface NotificationWords {
  title: string;
  body: string;
  url: string;
}

/**
 * The kinds the inbox lists: what happened to an account's stays, places, payments and account. A message is not one of them (the
 * messages have their own inbox, with their own count), nor is a notice that carries a secret (a code, a reset link).
 */
export const LISTED_KINDS = [
  'booking-requested',
  'booking-confirmed',
  'booking-lapsed',
  'payment-reminder',
  'booking-cancelled',
  'host-booking-cancelled',
  'booking-withdrawn',
  'booking-accepted',
  'booking-declined',
  'booking-expired',
  'calendar-conflict',
  'outside-calendar-stopped',
  'outside-calendar-answering',
  'guide-voiced',
  'stay-paid',
  'payment-confirmed',
  'arrival-instructions',
  'administrator-acting',
  'setting-proposal-decided',
  'password-changed',
  'monthly-donation-interrupted',
  'invoice-awaiting-host',
  'invoice-issued',
  'deposit-hold-failed',
  'telling-given-up',
  'feature-reservation-ending',
  'host-debt-incurred',
  'welcome',
  'terms-announced',
  'moderation-decided',
  'account-suspended',
  'account-reinstated',
  'listing-reinstated',
] as const;

/**
 * Words a notice for the inbox, in the language it was owed in, with the page from the site's root: as its push says it where it is
 * pushed (`pushMessageOf`), and in the same few words for the kinds that are told by email only. It says what happened, never more
 * than the notice. Null for a kind the inbox does not list.
 */
export function notificationWordsOf(notice: NoticeToSend): NotificationWords | null {
  if (!(LISTED_KINDS as readonly string[]).includes(notice.kind)) return null;
  const pushed = pushMessageOf(notice, '');
  if (pushed) return { title: pushed.title, body: pushed.body, url: pushed.url };

  const fr = notice.lang.toLowerCase().startsWith('fr');
  const page = (path: string) => `${fr ? '' : '/en'}/${path}`;
  const say = (title: [string, string], body: [string, string], url: string): NotificationWords => ({
    title: fr ? frenchTypography(title[0]) : title[1],
    body: fr ? frenchTypography(body[0]) : body[1],
    url,
  });

  switch (notice.kind) {
    case 'booking-accepted':
      return say(
        ['Demande acceptée', 'Request accepted'],
        [
          'Votre hôte a accepté votre demande. Payez votre séjour avant qu’elle expire.',
          'Your host accepted your request. Pay for your stay before it lapses.',
        ],
        page(`bookings/#${encodeURIComponent(notice.bookingId)}`),
      );
    case 'booking-declined':
      return say(
        ['Demande refusée', 'Request declined'],
        ['Votre hôte n’a pas pu accepter votre demande.', 'Your host could not accept your request.'],
        page(`bookings/#${encodeURIComponent(notice.bookingId)}`),
      );
    case 'booking-expired':
      return say(
        ['Demande expirée', 'Request expired'],
        [
          'Votre demande n’a pas eu de réponse à temps. Rien ne vous a été prélevé.',
          'Your request was not answered in time. Nothing was charged.',
        ],
        page(`bookings/#${encodeURIComponent(notice.bookingId)}`),
      );
    case 'booking-withdrawn':
      return say(
        ['Demande retirée', 'Request withdrawn'],
        [
          'Le voyageur a retiré sa demande avant votre réponse : ses nuits sont de nouveau libres.',
          'The traveller withdrew their request before you answered: its nights are free again.',
        ],
        page(hostBookingsPath(notice)),
      );
    case 'calendar-conflict':
      return say(
        ['Conflit de calendrier', 'Calendar conflict'],
        [
          'Une réservation tombe sur des nuits prises dans un calendrier lié.',
          'A booking falls on nights taken in a linked calendar.',
        ],
        page(`host/#${encodeURIComponent(notice.listingId)}`),
      );
    case 'stay-paid':
      return say(
        ['Réservation confirmée', 'Booking confirmed'],
        [
          'Un séjour dans votre logement est payé : sa réservation est confirmée.',
          'A stay at your place is paid: its booking is confirmed.',
        ],
        page(hostBookingsPath(notice)),
      );
    case 'payment-confirmed':
      return say(
        ['Paiement confirmé', 'Payment confirmed'],
        ['Votre séjour est payé. Bon voyage !', 'Your stay is paid. Have a good trip!'],
        page(`bookings/#${encodeURIComponent(notice.bookingId)}`),
      );
    case 'arrival-instructions':
      return say(
        ['Instructions d’arrivée', 'Arrival instructions'],
        ['Votre hôte vous dit comment arriver.', 'Your host tells you how to arrive.'],
        page(`bookings/#${encodeURIComponent(notice.bookingId)}`),
      );
    case 'administrator-acting':
      return say(
        ['Intervention de l’équipe', 'The team is acting'],
        [
          'Un administrateur d’Akoste agit sur votre compte, pour la raison qu’il a donnée.',
          'An Akoste administrator is acting on your account, for the reason they gave.',
        ],
        page('account/'),
      );
    case 'setting-proposal-decided':
      return say(
        ['Proposition traitée', 'Proposal decided'],
        ['La proposition de réglage que vous avez faite a reçu une réponse.', 'The setting you proposed was answered.'],
        page(`host/#${encodeURIComponent(notice.listingId)}`),
      );
    case 'password-changed':
      return say(
        ['Mot de passe changé', 'Password changed'],
        [
          'Le mot de passe de votre compte a été changé. Si ce n’est pas vous, écrivez au support.',
          'Your account’s password was changed. If it was not you, write to support.',
        ],
        page('support/'),
      );
    case 'monthly-donation-interrupted':
      return say(
        ['Don mensuel interrompu', 'Monthly donation interrupted'],
        ['Votre don mensuel n’a pas pu être prélevé.', 'Your monthly donation could not be taken.'],
        page('donate/'),
      );
    case 'invoice-awaiting-host':
      return say(
        ['Facture à émettre', 'Invoice to issue'],
        ['Un voyageur demande une facture pour son séjour.', 'A traveller asks for an invoice for their stay.'],
        page('host/#invoicing'),
      );
    case 'invoice-issued':
      return say(
        ['Facture disponible', 'Invoice available'],
        [`La facture ${notice.number} de votre séjour est prête.`, `Invoice ${notice.number} for your stay is ready.`],
        page(`invoice/?booking=${encodeURIComponent(notice.bookingId)}`),
      );
    case 'deposit-hold-failed':
      return say(
        ['Caution non bloquée', 'Deposit not held'],
        ['La caution d’un séjour n’a pas pu être bloquée.', 'The deposit of a stay could not be held.'],
        page(notice.side === 'host' ? hostBookingsPath(notice) : `bookings/#${encodeURIComponent(notice.bookingId)}`),
      );
    case 'telling-given-up':
      return say(
        ['Réservation non transmise', 'Booking not passed on'],
        [
          `${tellingNotPassedOn(notice.subject, true)} à votre gestionnaire de canaux : faites-le à la main.`,
          `${tellingNotPassedOn(notice.subject, false)} to your channel manager: do it there by hand.`,
        ],
        page('hotels/'),
      );
    case 'feature-reservation-ending': {
      const day = new Date(notice.until).toLocaleDateString(fr ? 'fr-FR' : 'en-GB', {
        dateStyle: 'long',
        timeZone: 'UTC',
      });
      return say(
        ['Réservation bientôt terminée', 'Reservation ending soon'],
        [
          `« ${notice.description} » sera ouverte à tous le ${day}.`,
          `“${notice.description}” opens to everyone on ${day}.`,
        ],
        page('features/#mine'),
      );
    }
    case 'host-debt-incurred':
      return say(
        ['Remboursement à retenir', 'Refund to deduct'],
        [
          'Un remboursement accordé après votre reversement sera retenu sur vos prochains reversements.',
          'A refund granted after your payout will be deducted from your next payouts.',
        ],
        page('host/payouts/'),
      );
    case 'welcome':
      return say(
        ['Bienvenue sur Akoste', 'Welcome to Akoste'],
        ['Votre passeport a reçu son premier tampon.', 'Your passport got its first stamp.'],
        page('passport/'),
      );
    case 'terms-announced': {
      const day = new Date(notice.effectiveAt).toLocaleDateString(fr ? 'fr-FR' : 'en-GB', {
        dateStyle: 'long',
        timeZone: 'UTC',
      });
      return say(
        ['Nouvelles conditions d’utilisation', 'New terms of use'],
        [
          `La version ${notice.termsVersion} des conditions d’utilisation s’appliquera le ${day}.`,
          `Version ${notice.termsVersion} of the terms of use takes effect on ${day}.`,
        ],
        page('terms/'),
      );
    }
    case 'moderation-decided':
    case 'account-suspended':
    case 'account-reinstated':
    case 'listing-reinstated': {
      // A decision told to the person it concerns (ADR 154): the same words as its email, the line the inbox shows.
      const lang = fr ? 'fr' : 'en';
      const words =
        notice.kind === 'moderation-decided'
          ? moderationDecidedWords(notice, lang)
          : notice.kind === 'listing-reinstated'
            ? listingReinstatedWords(notice, lang)
            : accountSuspensionWords(notice, lang);
      return { title: words.title, body: words.line, url: page(words.action.path) };
    }
    default:
      return null;
  }
}

/** What a telling given up was about, as a sentence starts it, up to the channel manager it was not passed on to (ADR 183). */
export function tellingNotPassedOn(subject: 'reservation' | 'change' | 'cancellation', fr: boolean): string {
  if (subject === 'change')
    return fr ? 'Un changement de dates n’a pas pu être transmis' : 'A change of dates could not be passed on';
  if (subject === 'cancellation')
    return fr ? 'Une annulation n’a pas pu être transmise' : 'A cancellation could not be passed on';
  return fr ? 'Une réservation n’a pas pu être transmise' : 'A booking could not be passed on';
}
