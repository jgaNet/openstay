/** A file as it is stored: its type, read from its bytes when it was uploaded, and the bytes as they were uploaded. */
export interface StoredFile {
  type: string;
  bytes: Uint8Array;
}

/**
 * The bytes of the uploads, as Messaging keeps them: the conversation holds what each upload is and whether it is attached, the file
 * store holds the bytes. Its adapter writes them in the same transaction as the upload, so an upload that is refused stores nothing.
 */
export interface IAttachmentFiles {
  put(id: string, file: StoredFile): Promise<void>;
  find(id: string): Promise<StoredFile | null>;
}
