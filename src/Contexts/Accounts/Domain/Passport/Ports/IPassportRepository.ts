import { IResult } from '@Architecture/Domain';

import { TravellerPassport } from '@Contexts/Accounts/Domain/Passport/TravellerPassport';

/** The passports as aggregates: one per account, loaded and saved whole. It answers no fact about the collection. */
export interface IPassportRepository {
  /** The account's passport, or null when it was never opened. */
  findByAccount(accountId: string): Promise<TravellerPassport | null>;
  /** The passport whose photo, current or not, carries this id, or null. */
  findByPhoto(photoId: string): Promise<TravellerPassport | null>;
  /** The passport whose photo upload link, open or not, carries this secret, or null. */
  findByPhotoUploadLink(secret: string): Promise<TravellerPassport | null>;
  save(passport: TravellerPassport): Promise<IResult<undefined>>;
}
