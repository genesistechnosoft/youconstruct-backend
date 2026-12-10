export const EMAIL_SENDER = Symbol('EMAIL_SENDER');

export type EmailMessage = {
  to: string;
  subject: string;
  text: string;
};

export interface EmailSender {
  /** False when no real provider is wired and emails cannot reach users. */
  isAvailable(): boolean;
  send(message: EmailMessage): Promise<void>;
}
