/**
 * The secret of a passport photo's upload link, made by whatever draws randomness (as a listing's, ADR 130). Its answer is a plain
 * value the passport validates; it is never derived from the account, so it tells nobody whose passport it is.
 */
export interface IPassportPhotoUploadSecrets {
  /** A new secret: at least 32 letters and digits, different on every call. */
  generate(): string;
}
