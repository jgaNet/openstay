import { PassportPhotoBytesView, PassportRecordView } from '@Contexts/Accounts/Domain/Passport/PassportReadModels';

/** The passports as read models, for the screens. Never an aggregate. */
export interface IPassportQueries {
  /** The account's passport as it is stored, or null when it was never opened. */
  findByAccount(accountId: string): Promise<PassportRecordView | null>;
  /** The passport whose current photo carries this id, or null: a photo replaced or removed is no longer read. */
  findByPhoto(photoId: string): Promise<PassportRecordView | null>;
  /** The bytes of a photo kept under this id, or null. */
  findPhoto(photoId: string): Promise<PassportPhotoBytesView | null>;
}
