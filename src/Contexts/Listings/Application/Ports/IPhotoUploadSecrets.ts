/**
 * The secret of a listing's upload link, made by whatever draws randomness (ADR 130). Its answer is a plain value the listing
 * validates; it is never derived from the listing, so it tells nobody which listing it is.
 */
export interface IPhotoUploadSecrets {
  /** A new secret: at least 32 letters and digits, different on every call. */
  generate(): string;
}
