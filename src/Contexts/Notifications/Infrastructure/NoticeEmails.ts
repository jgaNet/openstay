import { NoticeToSend } from '@Contexts/Notifications/Application/Ports/INoticeService';

/** A notice as an email reads it: its subject and its plain text. */
export interface NoticeEmail {
  subject: string;
  text: string;
}

type Lang = 'fr' | 'en';

/** The language a notice is written in: French when the account reads French, English otherwise (feature 86). */
const languageOf = (lang: string): Lang => (lang.toLowerCase().startsWith('fr') ? 'fr' : 'en');

/**
 * Each notice worded as an email, in the language it was owed in, with the page of the site where the person acts on it. The
 * site serves French at its root and English under `/en` (`site/`). The text says what happened and where to look; it never
 * carries more than the notice does, so nothing the site would hide (an address, an amount) leaves by email: the arrival
 * instructions are told to the traveller the site shows them to, the day they become theirs (ADR 118).
 */
export function noticeEmail(notice: NoticeToSend, site: string): NoticeEmail {
  const lang = languageOf(notice.lang);
  const root = site.replace(/\/+$/, '');
  const page = (path: string) => `${root}${lang === 'en' ? '/en' : ''}/${path}`;
  const signature =
    lang === 'fr'
      ? '\n\n—\nOpenStay\nCet e-mail vous est envoyé par OpenStay.'
      : '\n\n—\nOpenStay\nThis email was sent by OpenStay.';

  switch (notice.kind) {
    case 'stay-paid': {
      const releasedBy = notice.releasedBy ? arrivalTime(notice.releasedBy, notice.timeZone ?? 'UTC', lang) : null;
      return lang === 'fr'
        ? {
            subject: 'Paiement reçu pour un séjour',
            text:
              `Bonjour,\n\nLe voyageur a payé par carte son séjour du ${notice.checkIn} au ${notice.checkOut}. ` +
              `Le paiement est reçu par OpenStay ; il vous sera versé une fois l'arrivée confirmée par le voyageur, ` +
              `ou 24 heures après l'heure d'arrivée s'il ne signale rien. ` +
              (releasedBy
                ? `Sans signalement, le versement est libéré au plus tard le ${releasedBy}, puis viré selon votre rythme de versement. `
                : '') +
              `Vous n'avez rien à faire.\n\n` +
              `Voir la réservation : ${page('host/')}` +
              signature,
          }
        : {
            subject: 'Payment received for a stay',
            text:
              `Hello,\n\nThe traveller paid by card for their stay from ${notice.checkIn} to ${notice.checkOut}. ` +
              `OpenStay has received the payment; it will be paid out to you once the traveller confirms their arrival, ` +
              `or 24 hours after the arrival time if they report nothing. ` +
              (releasedBy
                ? `If nothing is reported, the payout is released by ${releasedBy} at the latest, then transferred on your payout schedule. `
                : '') +
              `There is nothing for you to do.\n\n` +
              `See the booking: ${page('host/')}` +
              signature,
          };
    }

    case 'payment-confirmed': {
      const paidAt = arrivalTime(notice.paidAt, notice.timeZone ?? 'UTC', lang);
      const amount = money(notice.amount, notice.currency, lang);
      const booking = page(`bookings/#${encodeURIComponent(notice.bookingId)}`);
      return lang === 'fr'
        ? {
            subject: 'Votre paiement est confirmé',
            text:
              `Bonjour,\n\nVotre paiement de ${amount} pour votre séjour du ${notice.checkIn} au ${notice.checkOut} ` +
              `a bien été reçu le ${paidAt}. Votre réservation est payée.\n\n` +
              `Vos instructions d'arrivée vous seront envoyées la veille de votre arrivée.\n\n` +
              `Voir la réservation et le reçu : ${booking}` +
              signature,
          }
        : {
            subject: 'Your payment is confirmed',
            text:
              `Hello,\n\nYour payment of ${amount} for your stay from ${notice.checkIn} to ${notice.checkOut} ` +
              `was received on ${paidAt}. Your booking is paid.\n\n` +
              `Your arrival instructions will be sent to you the day before you arrive.\n\n` +
              `See the booking and the receipt: ${booking}` +
              signature,
          };
    }

    case 'arrival-instructions': {
      const when = arrivalTime(notice.arrivesAt, notice.timeZone, lang);
      const instructions = notice.instructions;
      return lang === 'fr'
        ? {
            subject: "Vos instructions d'arrivée",
            text:
              `Bonjour,\n\nVotre séjour commence demain : vous pouvez arriver à partir du ${when}.\n\n` +
              (instructions
                ? `Les instructions de votre hôte :\n\n${instructions}\n\n`
                : `Votre hôte n'a pas laissé d'instructions : écrivez-lui dans la conversation de la réservation.\n\n`) +
              `Une fois arrivé, confirmez votre arrivée ; en cas de problème, ouvrez une réclamation : ${page('bookings/')}` +
              signature,
          }
        : {
            subject: 'Your arrival instructions',
            text:
              `Hello,\n\nYour stay begins tomorrow: you may arrive from ${when}.\n\n` +
              (instructions
                ? `Your host's instructions:\n\n${instructions}\n\n`
                : `Your host left no instructions: write to them in the booking's conversation.\n\n`) +
              `Once there, confirm your arrival; if something is wrong, open a claim: ${page('bookings/')}` +
              signature,
          };
    }

    case 'administrator-acting': {
      const from = arrivalTime(notice.startedAt, 'UTC', lang);
      const until = arrivalTime(notice.endsAt, 'UTC', lang);
      return lang === 'fr'
        ? {
            subject: 'Un administrateur d’OpenStay agit sur votre compte',
            text:
              `Bonjour,\n\nUn administrateur d’OpenStay agit sur votre compte du ${from} jusqu’au ${until}, pour cette raison :\n\n` +
              `    ${notice.reason}\n\n` +
              `Si vous ne vous y attendiez pas, écrivez au support d’OpenStay : ${page('support/')}` +
              signature,
          }
        : {
            subject: 'An administrator of OpenStay is acting on your account',
            text:
              `Hello,\n\nAn administrator of OpenStay is acting on your account from ${from} until ${until}, for this reason:\n\n` +
              `    ${notice.reason}\n\n` +
              `If you did not expect it, write to OpenStay's support: ${page('support/')}` +
              signature,
          };
    }

    case 'email-verification':
      return lang === 'fr'
        ? {
            subject: `Votre code OpenStay : ${notice.code}`,
            text:
              `Bonjour,\n\nVoici le code pour confirmer votre adresse e-mail sur OpenStay :\n\n    ${notice.code}\n\n` +
              `Il est valable quelques minutes. Si vous n'avez rien demandé, ignorez cet e-mail : votre compte reste inchangé.` +
              signature,
          }
        : {
            subject: `Your OpenStay code: ${notice.code}`,
            text:
              `Hello,\n\nHere is the code to confirm your email address on OpenStay:\n\n    ${notice.code}\n\n` +
              `It is valid for a few minutes. If you did not ask for it, ignore this email: your account is unchanged.` +
              signature,
          };

    case 'booking-confirmed':
      return lang === 'fr'
        ? {
            subject: 'Nouvelle réservation confirmée',
            text:
              `Bonjour,\n\nUn séjour vient d'être réservé dans votre logement.\n\nVoir la réservation : ${page('host/')}` +
              signature,
          }
        : {
            subject: 'New booking confirmed',
            text: `Hello,\n\nA stay was just booked at your place.\n\nSee the booking: ${page('host/')}` + signature,
          };

    case 'booking-requested':
      return lang === 'fr'
        ? {
            subject: 'Une demande de réservation attend votre réponse',
            text:
              `Bonjour,\n\nUn voyageur demande à réserver votre logement. Acceptez ou refusez la demande avant qu'elle n'expire.\n\n` +
              `Accepter ou refuser : ${page(`request/#${encodeURIComponent(notice.bookingId)}`)}` +
              signature,
          }
        : {
            subject: 'A booking request is waiting for you',
            text:
              `Hello,\n\nA traveller asks to book your place. Accept or decline the request before it expires.\n\n` +
              `Accept or decline: ${page(`request/#${encodeURIComponent(notice.bookingId)}`)}` +
              signature,
          };

    case 'booking-accepted':
      return lang === 'fr'
        ? {
            subject: 'Votre demande de réservation est acceptée',
            text:
              `Bonjour,\n\nL'hôte a accepté votre demande de réservation. Payez votre séjour pour le confirmer : ` +
              `sans paiement avant l'échéance indiquée sur votre réservation, elle expire et les nuits sont libérées.\n\n` +
              `Payer le séjour : ${page(`bookings/#${encodeURIComponent(notice.bookingId)}`)}` +
              signature,
          }
        : {
            subject: 'Your booking request was accepted',
            text:
              `Hello,\n\nThe host accepted your booking request. Pay for your stay to confirm it: ` +
              `if it is not paid by the time shown on your booking, it lapses and the nights are released.\n\n` +
              `Pay for the stay: ${page(`bookings/#${encodeURIComponent(notice.bookingId)}`)}` +
              signature,
          };

    case 'booking-declined':
    case 'booking-expired': {
      const declined = notice.kind === 'booking-declined';
      return lang === 'fr'
        ? {
            subject: declined
              ? "Votre demande de réservation n'a pas été acceptée"
              : 'Votre demande de réservation a expiré',
            text:
              `Bonjour,\n\n` +
              (declined
                ? `L'hôte n'a pas pu accepter votre demande de réservation.`
                : `L'hôte n'a pas répondu à votre demande de réservation à temps.`) +
              ` Vous n'avez rien payé, et ces nuits ne vous sont plus réservées.\n\n` +
              `Chercher un autre logement : ${page('')}` +
              signature,
          }
        : {
            subject: declined ? 'Your booking request was not accepted' : 'Your booking request expired',
            text:
              `Hello,\n\n` +
              (declined
                ? `The host could not accept your booking request.`
                : `The host did not answer your booking request in time.`) +
              ` You paid nothing, and these nights are no longer held for you.\n\n` +
              `Find another place: ${page('')}` +
              signature,
          };
    }

    case 'booking-cancelled':
      return lang === 'fr'
        ? {
            subject: 'Votre séjour a été annulé',
            text:
              `Bonjour,\n\nVotre séjour a été annulé par OpenStay. Ce qui vous est dû vous sera remboursé.\n\n` +
              `Voir vos réservations : ${page('bookings/')}` +
              signature,
          }
        : {
            subject: 'Your stay was cancelled',
            text:
              `Hello,\n\nYour stay was cancelled by OpenStay. What you are owed will be refunded.\n\n` +
              `See your bookings: ${page('bookings/')}` +
              signature,
          };

    case 'message':
      return lang === 'fr'
        ? {
            subject: 'Nouveau message sur OpenStay',
            text: `Bonjour,\n\nVous avez reçu un nouveau message.\n\nLe lire : ${page('bookings/')}` + signature,
          }
        : {
            subject: 'New message on OpenStay',
            text: `Hello,\n\nYou have a new message.\n\nRead it: ${page('bookings/')}` + signature,
          };

    case 'setting-proposal-decided': {
      const listing = page(`host/#${encodeURIComponent(notice.listingId)}`);
      const label = notice.labels ? notice.labels[lang] : notice.setting;
      if (lang === 'fr') {
        const said =
          notice.outcome === 'accepted'
            ? `a été accepté : il rejoint la liste des cadres sous le nom « ${label} », et votre logement l'a désormais. Les voyageurs peuvent le chercher.`
            : notice.outcome === 'merged'
              ? `correspond à un cadre déjà proposé, « ${label} » : votre logement l'a désormais, et les voyageurs le trouvent par lui.`
              : `n'a pas été retenu. Motif : ${notice.reason ?? ''}`;
        return {
          subject: `Votre proposition de cadre « ${notice.wording} »`,
          text:
            `Bonjour,\n\nLe cadre « ${notice.wording} » que vous avez proposé pour « ${notice.title} » ${said}\n\n` +
            `Voir le logement : ${listing}` +
            signature,
        };
      }
      const said =
        notice.outcome === 'accepted'
          ? `was accepted: it joins the list of settings as "${label}", and your place now has it. Travellers can search by it.`
          : notice.outcome === 'merged'
            ? `matches a setting already on the list, "${label}": your place now has it, and travellers find it by it.`
            : `was not kept. Reason: ${notice.reason ?? ''}`;
      return {
        subject: `Your proposed setting "${notice.wording}"`,
        text:
          `Hello,\n\nThe setting "${notice.wording}" you proposed for "${notice.title}" ${said}\n\n` +
          `See the place: ${listing}` +
          signature,
      };
    }
    case 'calendar-conflict':
      return lang === 'fr'
        ? {
            subject: 'Conflit de calendrier sur une réservation',
            text:
              `Bonjour,\n\nUn calendrier lié à votre logement bloque des nuits déjà réservées sur OpenStay, ` +
              `du ${notice.from} au ${notice.to}. Vérifiez votre calendrier pour éviter une double réservation.\n\n` +
              `Calendrier en cause : ${notice.url}\nVoir la réservation : ${page('host/')}` +
              signature,
          }
        : {
            subject: 'Calendar conflict with a booking',
            text:
              `Hello,\n\nA calendar linked to your place blocks nights already booked on OpenStay, ` +
              `from ${notice.from} to ${notice.to}. Check your calendar to avoid a double booking.\n\n` +
              `Calendar involved: ${notice.url}\nSee the booking: ${page('host/')}` +
              signature,
          };
  }
}

/** When the traveller may arrive, told in the listing's time zone, or when a session acting on an account starts and ends, in UTC: the day and the hour, and the zone's name. */
function arrivalTime(arrivesAt: string, timeZone: string, lang: Lang): string {
  const at = new Date(arrivesAt);
  const parts = new Intl.DateTimeFormat(lang === 'fr' ? 'fr-FR' : 'en-GB', {
    timeZone,
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(at);
  return `${parts} (${timeZone})`;
}

/** An amount in the minor unit of its currency, written as the reader writes money: 32000 EUR is « 320,00 € » in French. */
function money(amount: number, currency: string, lang: Lang): string {
  const format = new Intl.NumberFormat(lang === 'fr' ? 'fr-FR' : 'en-GB', { style: 'currency', currency });
  const digits = format.resolvedOptions().maximumFractionDigits ?? 2;
  return format.format(amount / 10 ** digits);
}

/** Who a notice is for: the account the email goes to (a verification's address is the notice's own, the one to verify). */
export function recipientOf(notice: NoticeToSend): { accountId: string; address?: string } {
  switch (notice.kind) {
    case 'email-verification':
      return { accountId: notice.accountId, address: notice.email };
    case 'booking-confirmed':
    case 'booking-requested':
    case 'calendar-conflict':
    case 'stay-paid':
    case 'setting-proposal-decided':
      return { accountId: notice.hostId };
    case 'arrival-instructions':
    case 'administrator-acting':
    case 'payment-confirmed':
    case 'booking-accepted':
    case 'booking-declined':
    case 'booking-expired':
    case 'booking-cancelled':
    case 'message':
      return { accountId: notice.accountId };
  }
}
