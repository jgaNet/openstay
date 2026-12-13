/** The key a browser subscribes with (the VAPID public key, base64url), null when Port Ouvert pushes nothing (ADR 129). */
export interface PushKeyView {
  publicKey: string | null;
}
