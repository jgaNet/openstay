/**
 * The language an account reads its notices in (feature 86), asked when a notice is owed: the notice keeps the answer, so a later
 * change of language changes only the notices that arise afterwards. Accounts keeps the language and owns the fact; this is
 * Notifications' own question, answered by an adapter over Accounts' read model (docs/adr/0085-the-language-of-an-account-is-accounts-fact-and-each-notice-keeps-the-language-it-was-owed-in.md).
 */
export interface IRecipientLanguages {
  languageOf(accountId: string): Promise<string>;
}
