/**
 * The source of the temporary passwords an invitation gives (ADR 237): randomness, which the domain does not make. It proposes
 * twelve characters a person can type; the Account aggregate checks their shape and keeps only their hash.
 */
export interface ITemporaryPasswords {
  propose(): string;
}
