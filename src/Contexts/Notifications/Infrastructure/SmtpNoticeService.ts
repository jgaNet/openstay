import { createTransport } from 'nodemailer';

import { INoticeService, NoticeToSend } from '@Contexts/Notifications/Application/Ports/INoticeService';
import { IRecipientAddresses } from '@Contexts/Notifications/Application/Ports/IRecipientAddresses';
import { noticeEmail, recipientOf } from '@Contexts/Notifications/Infrastructure/NoticeEmails';

/** An email as it leaves: who from and to, what it says in plain text and laid out in HTML, and the id it is known by. */
export interface OutgoingEmail {
  from: string;
  to: string;
  subject: string;
  text: string;
  html: string;
  messageId: string;
}

/** What sends an email: SMTP in production, a fake in the specs. It throws when the server refuses or cannot be reached. */
export type Mailer = (email: OutgoingEmail) => Promise<void>;

export interface SmtpSettings {
  host: string;
  /** 465 is SMTP over TLS from the first byte; any other port starts in clear and is upgraded with STARTTLS. */
  port: number;
  user: string;
  password: string;
}

/** A mailer over SMTP, authenticated, never sending in clear: OVH's `ssl0.ovh.net:465` with the mailbox's address and password. */
export function smtpMailer({ host, port, user, password }: SmtpSettings, timeoutMs = 10000): Mailer {
  const transport = createTransport({
    host,
    port,
    secure: port === 465,
    requireTLS: port !== 465,
    auth: { user, pass: password },
    connectionTimeout: timeoutMs,
    greetingTimeout: timeoutMs,
    socketTimeout: timeoutMs,
  });
  return async email => {
    await transport.sendMail(email);
  };
}

/**
 * The notices sent by email over SMTP: each written in the language it was owed in (NoticeEmails), in plain text and in the
 * site's design (one email, both parts: a client that reads no HTML shows the text), from `from`, to the address
 * of the account it is for, asked of Accounts as it is sent. A notice counts as accepted once the SMTP server took the email;
 * a refusal or a server that cannot be reached is not accepted, and the notice is offered again under the same id, which the
 * email carries as its Message-ID. An account with no address (closed, or unknown) has nothing to receive: its notice is
 * accepted, so that it is not offered for ever.
 */
export class SmtpNoticeService implements INoticeService {
  constructor(
    private readonly mailer: Mailer,
    private readonly addresses: IRecipientAddresses,
    private readonly from: string,
    private readonly site: string,
  ) {}

  async send(notice: NoticeToSend): Promise<boolean> {
    const recipient = recipientOf(notice);
    const to = recipient.address ?? (await this.addresses.addressOf(recipient.accountId));
    if (!to) return true;

    const { subject, text, html } = noticeEmail(notice, this.site);
    const domain =
      this.from
        .split('@')
        .pop()
        ?.replace(/[<>\s]/g, '') || 'openstay';
    try {
      await this.mailer({ from: this.from, to, subject, text, html, messageId: `<${notice.id}@${domain}>` });
      return true;
    } catch {
      return false;
    }
  }
}
