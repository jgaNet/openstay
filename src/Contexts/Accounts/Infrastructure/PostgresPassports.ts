import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { IPassportRepository } from '@Contexts/Accounts/Domain/Passport/Ports/IPassportRepository';
import { PassportSnapshot, TravellerPassport } from '@Contexts/Accounts/Domain/Passport/TravellerPassport';

/**
 * The passports, in the `accounts` schema (ADR 145): one row per account, its texts and choices as JSON, and the id of its photo
 * apart, so an upheld report finds the passport by the photo it was about, and the secret of its photo upload link apart too, so
 * the link finds its passport and no screen reads it. The bytes of the photos are in `passport_photos`.
 */
export const PASSPORTS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS passports (
    id TEXT NOT NULL PRIMARY KEY,
    account_id TEXT NOT NULL UNIQUE,
    photo_id TEXT,
    data TEXT NOT NULL,
    version INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS passports_photo ON passports (photo_id);
  ALTER TABLE passports ADD COLUMN IF NOT EXISTS photo_link TEXT;
  ALTER TABLE passports ADD COLUMN IF NOT EXISTS photo_link_expires_at TEXT;
  ALTER TABLE passports ADD COLUMN IF NOT EXISTS photo_link_used BOOLEAN NOT NULL DEFAULT FALSE;
  CREATE INDEX IF NOT EXISTS passports_photo_link ON passports (photo_link);
`;

export type PassportRow = {
  id: string;
  account_id: string;
  photo_id: string | null;
  data: string;
  version: number;
  photo_link?: string | null;
  photo_link_expires_at?: string | null;
  photo_link_used?: boolean | null;
};
export type PassportData = Omit<PassportSnapshot, 'id' | 'accountId' | 'version' | 'photoUploadLink'>;

export function passportFromRow(row: PassportRow): PassportSnapshot {
  const data = JSON.parse(row.data) as PassportData;
  const photoUploadLink =
    row.photo_link && row.photo_link_expires_at
      ? { secret: row.photo_link, expiresAt: row.photo_link_expires_at, used: Boolean(row.photo_link_used) }
      : null;
  return { ...data, id: row.id, accountId: row.account_id, version: row.version, photoUploadLink };
}

/** A row as the screens read it: the passport as stored, without its version. */
export function passportViewFromRow(row: PassportRow): Omit<PassportSnapshot, 'version'> {
  const data = JSON.parse(row.data) as PassportData;
  return { ...data, id: row.id, accountId: row.account_id };
}

/**
 * The passports in the database. The version is the optimistic-concurrency check (ADR 8): a passport read at version n is stored
 * at n + 1 only if its row is still at n; two first saves of one account race on its one row, and the second is a conflict.
 */
export class PostgresPassports implements IPassportRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('accounts', PASSPORTS_SCHEMA);
  }

  async findByAccount(accountId: string): Promise<TravellerPassport | null> {
    const row = await this.database.get<PassportRow>('SELECT * FROM passports WHERE account_id = ?', accountId);
    return row ? TravellerPassport.fromSnapshot(passportFromRow(row)) : null;
  }

  async findByPhoto(photoId: string): Promise<TravellerPassport | null> {
    const row = await this.database.get<PassportRow>('SELECT * FROM passports WHERE photo_id = ?', photoId);
    return row ? TravellerPassport.fromSnapshot(passportFromRow(row)) : null;
  }

  async findByPhotoUploadLink(secret: string): Promise<TravellerPassport | null> {
    const row = await this.database.get<PassportRow>('SELECT * FROM passports WHERE photo_link = ?', secret);
    return row ? TravellerPassport.fromSnapshot(passportFromRow(row)) : null;
  }

  async save(passport: TravellerPassport): Promise<IResult<undefined>> {
    const s = passport.toSnapshot();
    const { id, accountId } = s;
    const data: PassportData = {
      firstName: s.firstName,
      lastName: s.lastName,
      presentation: s.presentation,
      languages: s.languages,
      city: s.city,
      photo: s.photo,
      shown: s.shown,
      preferences: s.preferences,
    };
    const conflict = () =>
      Result.fail(
        new ConcurrencyConflictException('Accounts', 'The passport changed since it was read', { accountId }),
      );
    const json = JSON.stringify(data);
    const photoId = data.photo?.id ?? null;
    const link = s.photoUploadLink?.secret ?? null;
    const linkExpiresAt = s.photoUploadLink?.expiresAt ?? null;
    const linkUsed = s.photoUploadLink?.used ?? false;

    if (passport.version === 0) {
      const inserted = await this.database.run(
        'INSERT INTO passports (id, account_id, photo_id, data, version, photo_link, photo_link_expires_at, ' +
          'photo_link_used) VALUES (?, ?, ?, ?, 1, ?, ?, ?) ON CONFLICT DO NOTHING',
        id,
        accountId,
        photoId,
        json,
        link,
        linkExpiresAt,
        linkUsed,
      );
      if (inserted === 0) return conflict();
    } else {
      const changes = await this.database.run(
        'UPDATE passports SET photo_id = ?, data = ?, version = ?, photo_link = ?, ' +
          'photo_link_expires_at = ?, photo_link_used = ? ' +
          'WHERE account_id = ? AND version = ?',
        photoId,
        json,
        passport.version + 1,
        link,
        linkExpiresAt,
        linkUsed,
        accountId,
        passport.version,
      );
      if (changes === 0) return conflict();
    }
    return Result.ok();
  }
}
