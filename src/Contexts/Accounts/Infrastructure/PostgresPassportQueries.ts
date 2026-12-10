import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { IPassportQueries } from '@Contexts/Accounts/Domain/Passport/Ports/IPassportQueries';
import { PassportPhotoBytesView, PassportRecordView } from '@Contexts/Accounts/Domain/Passport/PassportReadModels';

import { PASSPORTS_SCHEMA, PassportRow, passportViewFromRow } from './PostgresPassports';
import { PASSPORT_PHOTOS_SCHEMA } from './PostgresPassportPhotoFiles';

/** The passports read for the screens, from the tables the repository writes. */
export class PostgresPassportQueries implements IPassportQueries {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('accounts', PASSPORTS_SCHEMA);
    database.declare('accounts', PASSPORT_PHOTOS_SCHEMA);
  }

  async findByAccount(accountId: string): Promise<PassportRecordView | null> {
    const row = await this.database.get<PassportRow>('SELECT * FROM passports WHERE account_id = ?', accountId);
    return row ? passportViewFromRow(row) : null;
  }

  async findByPhoto(photoId: string): Promise<PassportRecordView | null> {
    const row = await this.database.get<PassportRow>('SELECT * FROM passports WHERE photo_id = ?', photoId);
    return row ? passportViewFromRow(row) : null;
  }

  async findPhoto(photoId: string): Promise<PassportPhotoBytesView | null> {
    const row = await this.database.get<{ type: string; bytes: Buffer }>(
      'SELECT type, bytes FROM passport_photos WHERE id = ?',
      photoId,
    );
    return row ? { type: row.type, bytes: new Uint8Array(row.bytes) } : null;
  }
}
