/**
 * The bytes of the documents sent for a listing's verification, as Listings keeps them (feature 106): the listing holds what each
 * document is, the file store holds its bytes under the document's id. Its adapter writes and deletes them in the same transaction as
 * the listing, so a refused document stores nothing, and a decision leaves nothing behind.
 */
export interface IVerificationDocumentFiles {
  put(documentId: string, file: { type: string; bytes: Uint8Array }): Promise<void>;
  /** Deletes the bytes of the documents given; one already gone is left as it is. */
  delete(documentIds: string[]): Promise<void>;
}
