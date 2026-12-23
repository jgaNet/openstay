import { IResult, Result } from '@Architecture/Domain';

import { FeatureReservationEndingNoticeBody, WithoutLanguage } from '@Contexts/Notifications/Domain/Notice/DTOs';
import { Notice } from '@Contexts/Notifications/Domain/Notice/Notice';
import { INoticeRepository } from '@Contexts/Notifications/Domain/Notice/Ports/INoticeRepository';
import { IRecipientLanguages } from '@Contexts/Notifications/Domain/Notice/Ports/IRecipientLanguages';

/** A reservation's end as Notifications reads it: its id, derived from the feature's, the end's and the account's, and its body. */
export type FeatureReservationEndingNotice = WithoutLanguage<FeatureReservationEndingNoticeBody> & { id: string };

/**
 * The rule of the notice of a reservation that ends (the feature-reservations storm): each account a reservation names, and the owner
 * and each manager of each organisation it names, is told once per reservation and end date, in their language, thirty days before
 * the end. The id is derived from the feature's, the end's and the account's, so a redelivered fact, or an account named both itself
 * and through an organisation, owes nothing new; an end extended is another date, and owes a notice again. It is not switched off by
 * a preference: the client paid for the reservation.
 *
 * Answers the notice it made owed, to be saved and announced by the caller, or null when it is owed already.
 */
export class FeatureReservationEndingNoticeOwing {
  constructor(
    private readonly notices: INoticeRepository,
    private readonly languages: IRecipientLanguages,
  ) {}

  async owe(owed: FeatureReservationEndingNotice): Promise<IResult<Notice | null>> {
    if (await this.notices.findById(owed.id)) return Result.ok(null);

    const { id, ...body } = owed;
    const lang = await this.languages.languageOf(body.accountId);
    const notice = Notice.create({ id, ...body, lang });
    const saved = await this.notices.save(notice);
    if (saved.isFailure()) return saved;
    return Result.ok(notice);
  }
}
