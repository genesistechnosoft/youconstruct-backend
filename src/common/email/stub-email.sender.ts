import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EmailMessage, EmailSender } from './email-sender.interface';

/**
 * Placeholder email sender. Nothing is delivered.
 *
 * Outside production the email OTP is returned in the API response (see
 * AuthService.genericOtpResponse), so local and staging testing works.
 * In production `isAvailable()` is false and email OTP routes refuse to run,
 * because an OTP that is neither delivered nor hidden would let anyone sign in.
 *
 * TODO: replace with a Twilio (SendGrid) sender and bind it to EMAIL_SENDER in
 * EmailModule. Once it is wired, `isAvailable()` should return true in production.
 */
@Injectable()
export class StubEmailSender implements EmailSender {
  private readonly logger = new Logger(StubEmailSender.name);
  private readonly nodeEnv: string;

  constructor(private readonly config: ConfigService) {
    this.nodeEnv = this.config.get<string>('NODE_ENV') ?? 'development';
  }

  isAvailable(): boolean {
    return this.nodeEnv !== 'production';
  }

  send(message: EmailMessage): Promise<void> {
    this.logger.warn(`Email skipped (no provider yet) to=${message.to}`);
    return Promise.resolve();
  }
}
