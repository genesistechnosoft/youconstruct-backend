import { Global, Module } from '@nestjs/common';
import { EMAIL_SENDER } from './email-sender.interface';
import { StubEmailSender } from './stub-email.sender';

@Global()
@Module({
  providers: [
    // TODO: swap StubEmailSender for a Twilio (SendGrid) sender.
    StubEmailSender,
    {
      provide: EMAIL_SENDER,
      useExisting: StubEmailSender,
    },
  ],
  exports: [EMAIL_SENDER],
})
export class EmailModule {}
