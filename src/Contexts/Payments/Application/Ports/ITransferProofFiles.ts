/**
 * The bytes of the proofs of transfer, as Payments keeps them (feature 73): the payment holds what the proof is, the file store holds
 * its bytes under the proof's id. Its adapter writes them in the same transaction as the payment, so a refused proof stores nothing.
 */
export interface ITransferProofFiles {
  put(proofId: string, file: { type: string; bytes: Uint8Array }): Promise<void>;
}
