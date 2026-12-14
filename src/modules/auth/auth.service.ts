import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpStatus,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService, JwtSignOptions } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { createHash, randomInt } from 'node:crypto';
import { v4 as uuid } from 'uuid';
import { OtpChannel, PlatformRole } from '../../../generated/prisma/client.js';
import {
  EMAIL_SENDER,
  type EmailSender,
} from '../../common/email/email-sender.interface';
import { DOMAIN_ERROR_CODES } from '../../common/errors/domain-error-code';
import {
  DomainException,
  domainBadRequest,
  domainConflict,
  domainForbidden,
} from '../../common/errors/domain-exception';
import type {
  AuthenticatedUser,
  JwtPayload,
} from '../../common/types/auth-user.type';
import {
  SMS_SENDER,
  type SmsSender,
} from '../../common/sms/sms-sender.interface';
import { RbacService } from '../rbac/rbac.service';
import {
  normalizeEmail,
  normalizePhone,
} from '../../common/utils/contact.util';
import { SecurityAuditService } from '../rbac/security-audit.service';
import { AuthRepository, type VerifiedContact } from './auth.repository';
import type { AuthOtpPurpose } from './dto/send-otp.dto';

/** Customers sign up through OTP AUTH; only dashboard roles use /auth/register. */
const SELF_REGISTER_ROLES: PlatformRole[] = [
  PlatformRole.VENDOR,
  PlatformRole.PROFESSIONAL,
];

const DASHBOARD_ROLES: PlatformRole[] = [
  PlatformRole.VENDOR,
  PlatformRole.PROFESSIONAL,
  PlatformRole.ADMIN,
  PlatformRole.SUPER_ADMIN,
];

const OTP_MAX_FAILURES = 3;
const OTP_LOCKOUT_WINDOW_MS = 15 * 60 * 1000;
const PASSWORD_RESET_PURPOSE = 'RESET_PASSWORD';
const LINK_PURPOSE = 'LINK';
const OTP_TTL_MS = 5 * 60 * 1000;
const PASSWORD_RESET_EXPIRES_IN = '10m';
const STEP_UP_EXPIRES_IN = '5m';
type StepUpPurpose =
  | 'BANK_ACCOUNT_CHANGE'
  | 'PAYOUT_REQUEST'
  | 'CONTACT_CHANGE';
type StepUpVia = 'PHONE' | 'EMAIL';
const STEP_UP_PURPOSES: readonly string[] = [
  'BANK_ACCOUNT_CHANGE',
  'PAYOUT_REQUEST',
  'CONTACT_CHANGE',
];
/** OTPs bound to one signed-in user: lookups and invalidation filter by userId. */
const USER_SCOPED_OTP_PURPOSES: readonly string[] = [
  LINK_PURPOSE,
  ...STEP_UP_PURPOSES,
];

type ContactUser = {
  id: string;
  platformRole: PlatformRole;
  isActive: boolean;
};

type PasswordResetJwtPayload = {
  userId: string;
  purpose: typeof PASSWORD_RESET_PURPOSE;
  iat?: number;
};

type StepUpJwtPayload = {
  userId: string;
  purpose: StepUpPurpose;
};

@Injectable()
export class AuthService {
  constructor(
    private readonly authRepository: AuthRepository,
    private readonly rbacService: RbacService,
    private readonly securityAudit: SecurityAuditService,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
    @Inject(SMS_SENDER) private readonly smsSender: SmsSender,
    @Inject(EMAIL_SENDER) private readonly emailSender: EmailSender,
  ) {}

  /** Vendor / professional email signup. Customers use OTP purpose AUTH. */
  async register(dto: {
    name: string;
    email: string;
    password: string;
    platformRole: PlatformRole;
  }) {
    if (!SELF_REGISTER_ROLES.includes(dto.platformRole)) {
      throw new ForbiddenException('This role cannot self-register');
    }

    const email = normalizeEmail(dto.email);
    if (!email) {
      throw new BadRequestException('Email is required');
    }

    this.assertStrongPassword(dto.password, dto.platformRole);

    const existingEmail = await this.authRepository.findUserByEmail(email);
    if (existingEmail) {
      throw new ConflictException('Email already registered');
    }

    const passwordHash = await bcrypt.hash(dto.password, 10);

    const user = await this.authRepository.createUser({
      name: dto.name,
      email,
      passwordHash,
      platformRole: dto.platformRole,
      provider: 'EMAIL',
    });

    this.securityAudit.log({
      actorUserId: user.id,
      actorRole: user.platformRole,
      action: 'REGISTER',
      result: 'SUCCESS',
      targetType: 'USER',
      targetId: user.id,
    });

    return this.generateTokens(user.id, user.platformRole);
  }

  /** Customer password login with phone or email (either verified identifier). */
  async login(dto: { email?: string; phone?: string; password: string }) {
    const contact = this.resolveContact(dto);

    const user = await this.authenticateWithPassword({
      email: contact.channel === OtpChannel.EMAIL ? contact.target : undefined,
      phone: contact.channel === OtpChannel.PHONE ? contact.target : undefined,
      password: dto.password,
    });

    if (user.platformRole !== PlatformRole.CUSTOMER) {
      this.securityAudit.log({
        actorUserId: user.id,
        actorRole: user.platformRole,
        action: 'LOGIN',
        result: 'FAILURE',
        metadata: { reason: 'wrong_lane', lane: 'customer' },
      });
      throw this.wrongLaneError();
    }

    this.securityAudit.log({
      actorUserId: user.id,
      actorRole: user.platformRole,
      action: 'LOGIN',
      result: 'SUCCESS',
      metadata: { lane: 'customer' },
    });

    return this.generateTokens(user.id, user.platformRole);
  }

  async dashboardLogin(dto: { email: string; password: string }) {
    const user = await this.authenticateWithPassword({
      email: normalizeEmail(dto.email),
      password: dto.password,
    });

    if (!DASHBOARD_ROLES.includes(user.platformRole)) {
      this.securityAudit.log({
        actorUserId: user.id,
        actorRole: user.platformRole,
        action: 'LOGIN',
        result: 'FAILURE',
        metadata: { reason: 'wrong_lane', lane: 'dashboard' },
      });
      throw new ForbiddenException(
        'Use the customer app login for this account',
      );
    }

    this.securityAudit.log({
      actorUserId: user.id,
      actorRole: user.platformRole,
      action: 'LOGIN',
      result: 'SUCCESS',
      metadata: { lane: 'dashboard' },
    });

    return this.generateTokens(user.id, user.platformRole);
  }

  /**
   * AUTH: one flow for customer login and signup. Returns isNewUser so the app
   * knows to ask for a name before verify.
   * RESET_PASSWORD: forgot password for an existing account.
   */
  async sendOtp(dto: {
    phone?: string;
    email?: string;
    purpose: AuthOtpPurpose;
  }) {
    const contact = this.resolveContact(dto);
    this.assertChannelAvailable(contact);
    await this.assertOtpNotLocked(contact.target, dto.purpose);

    const user = await this.findUserByContact(contact);

    if (dto.purpose === 'AUTH') {
      if (user) {
        this.assertCustomerCanUseOtpLogin(user);
      } else {
        await this.assertContactNotHeldByDeletedUser(contact);
      }

      const otp = await this.issueOtp(contact, dto.purpose, user?.id);
      return this.genericOtpResponse(otp, { isNewUser: !user });
    }

    if (!user || !user.isActive) {
      throw new BadRequestException(
        contact.channel === OtpChannel.PHONE
          ? 'Phone number is not registered'
          : 'Email is not registered',
      );
    }
    this.assertEmailResetAllowed(contact, user.platformRole);

    const otp = await this.issueOtp(contact, dto.purpose, user.id);
    return this.genericOtpResponse(otp);
  }

  async verifyOtp(dto: {
    phone?: string;
    email?: string;
    otp: string;
    purpose: AuthOtpPurpose;
    name?: string;
  }) {
    const contact = this.resolveContact(dto);
    this.assertChannelAvailable(contact);
    const record = await this.checkOtp(contact.target, dto.purpose, dto.otp);

    // Every check below runs before the OTP is marked used, so a fixable error
    // (missing name, wrong lane) does not burn the code.
    const user = await this.findUserByContact(contact);

    if (dto.purpose === 'AUTH') {
      if (user) {
        this.assertCustomerCanUseOtpLogin(user);
        await this.authRepository.markOtpVerified(record.id);
        await this.authRepository.markContactVerified(user.id, contact.channel);

        this.securityAudit.log({
          actorUserId: user.id,
          actorRole: user.platformRole,
          action: 'OTP_VERIFY',
          result: 'SUCCESS',
          metadata: { purpose: 'AUTH', channel: contact.channel },
        });

        return this.generateTokens(user.id, user.platformRole, {
          isNewUser: false,
        });
      }

      const name = dto.name?.trim();
      if (!name) {
        throw domainBadRequest(
          DOMAIN_ERROR_CODES.NAME_REQUIRED,
          'Name is required to create your account',
          [{ field: 'name', message: 'Name is required for a new account' }],
        );
      }
      await this.assertContactNotHeldByDeletedUser(contact);

      const isPhone = contact.channel === OtpChannel.PHONE;
      const created = await this.authRepository.createUser({
        name,
        ...(isPhone
          ? { phone: contact.target, isPhoneVerified: true }
          : { email: contact.target, isEmailVerified: true }),
        provider: isPhone ? 'PHONE' : 'EMAIL',
        platformRole: PlatformRole.CUSTOMER,
      });
      await this.authRepository.markOtpVerified(record.id);

      this.securityAudit.log({
        actorUserId: created.id,
        actorRole: created.platformRole,
        action: 'REGISTER',
        result: 'SUCCESS',
        targetType: 'USER',
        targetId: created.id,
        metadata: { via: 'OTP', channel: contact.channel },
      });

      return this.generateTokens(created.id, created.platformRole, {
        isNewUser: true,
      });
    }

    // RESET_PASSWORD
    if (!user || !user.isActive) {
      throw new UnauthorizedException('Invalid credentials');
    }
    this.assertEmailResetAllowed(contact, user.platformRole);
    // No user update here: resetPassword rejects tokens issued before the
    // user's updatedAt, so touching the row now would void this token.
    await this.authRepository.markOtpVerified(record.id);

    const passwordResetToken = this.jwtService.sign(
      {
        userId: user.id,
        purpose: PASSWORD_RESET_PURPOSE,
      } satisfies PasswordResetJwtPayload,
      {
        expiresIn: PASSWORD_RESET_EXPIRES_IN,
        secret: this.config.getOrThrow<string>('JWT_SECRET'),
      },
    );

    this.securityAudit.log({
      actorUserId: user.id,
      actorRole: user.platformRole,
      action: 'OTP_VERIFY',
      result: 'SUCCESS',
      metadata: { purpose: PASSWORD_RESET_PURPOSE, channel: contact.channel },
    });

    return {
      message: 'OTP verified successfully',
      data: { passwordResetToken },
    };
  }

  /**
   * Add or change the signed-in user's phone/email. The new value is saved
   * only after its OTP is verified. Replacing a value that is already verified
   * also needs a CONTACT_CHANGE step-up token (OTP to the current verified
   * phone or email).
   */
  async sendContactOtp(
    actor: AuthenticatedUser,
    dto: { phone?: string; email?: string; stepUpToken?: string },
  ) {
    const contact = this.resolveContact(dto);
    this.assertChannelAvailable(contact);
    const user = await this.getContactChangeUser(actor);
    this.assertContactChangeAllowed(user, contact, dto.stepUpToken);
    await this.assertContactFree(contact, user.id);
    await this.assertOtpNotLocked(contact.target, LINK_PURPOSE);

    const otp = await this.issueOtp(contact, LINK_PURPOSE, user.id);
    return this.genericOtpResponse(otp);
  }

  async verifyContactOtp(
    actor: AuthenticatedUser,
    dto: { phone?: string; email?: string; otp: string; stepUpToken?: string },
  ) {
    const contact = this.resolveContact(dto);
    this.assertChannelAvailable(contact);
    const user = await this.getContactChangeUser(actor);
    this.assertContactChangeAllowed(user, contact, dto.stepUpToken);
    const record = await this.checkOtp(
      contact.target,
      LINK_PURPOSE,
      dto.otp,
      user.id,
    );
    await this.assertContactFree(contact, user.id);

    const updated = await this.authRepository.setVerifiedContact(
      user.id,
      contact,
    );
    await this.authRepository.markOtpVerified(record.id);

    this.securityAudit.log({
      actorUserId: user.id,
      actorRole: user.platformRole,
      action: 'CONTACT_CHANGE',
      result: 'SUCCESS',
      targetType: 'USER',
      targetId: user.id,
      metadata: {
        channel: contact.channel,
        replaced:
          contact.channel === OtpChannel.PHONE
            ? Boolean(user.phone)
            : Boolean(user.email),
      },
    });

    return {
      message:
        contact.channel === OtpChannel.PHONE
          ? 'Phone number verified and saved'
          : 'Email verified and saved',
      data: updated,
    };
  }

  async resetPassword(dto: {
    passwordResetToken: string;
    newPassword: string;
  }) {
    let payload: PasswordResetJwtPayload;
    try {
      payload = this.jwtService.verify<PasswordResetJwtPayload>(
        dto.passwordResetToken,
        { secret: this.config.getOrThrow<string>('JWT_SECRET') },
      );
    } catch {
      throw new UnauthorizedException(
        'Invalid or expired password reset token',
      );
    }

    if (payload.purpose !== PASSWORD_RESET_PURPOSE || !payload.userId) {
      throw new UnauthorizedException(
        'Invalid or expired password reset token',
      );
    }

    const user = await this.authRepository.findUserWithPasswordById(
      payload.userId,
    );
    if (!user || !user.isActive) {
      throw new UnauthorizedException(
        'Invalid or expired password reset token',
      );
    }

    if (payload.iat && user.updatedAt.getTime() > payload.iat * 1000) {
      throw new UnauthorizedException(
        'Invalid or expired password reset token',
      );
    }

    this.assertStrongPassword(dto.newPassword, user.platformRole);
    const passwordHash = await bcrypt.hash(dto.newPassword, 10);
    await this.authRepository.updatePasswordHash(user.id, passwordHash);
    await this.authRepository.revokeRefreshTokensForUser(user.id);

    this.securityAudit.log({
      actorUserId: user.id,
      actorRole: user.platformRole,
      action: 'PASSWORD_RESET',
      result: 'SUCCESS',
    });

    return {
      message: 'Password reset successfully',
      data: null,
    };
  }

  /**
   * One endpoint to set or change the password, for every role.
   * - Account has a password: currentPassword is required and checked.
   * - Account has none (created through OTP): newPassword alone sets it.
   * Every other session is logged out; the caller gets fresh tokens so this
   * device stays signed in.
   */
  async updatePassword(
    actor: AuthenticatedUser,
    dto: { newPassword: string; currentPassword?: string },
  ) {
    if (actor.isImpersonation) {
      throw new ForbiddenException(
        'Password cannot be changed while impersonating',
      );
    }

    const user = await this.authRepository.findUserWithPasswordById(
      actor.userId,
    );
    if (!user || !user.isActive) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const hadPassword = Boolean(user.passwordHash);
    if (user.passwordHash) {
      if (!dto.currentPassword) {
        throw domainBadRequest(
          DOMAIN_ERROR_CODES.CURRENT_PASSWORD_REQUIRED,
          'Enter your current password to change it',
          [
            {
              field: 'currentPassword',
              message: 'currentPassword is required',
            },
          ],
        );
      }
      const isMatch = await bcrypt.compare(
        dto.currentPassword,
        user.passwordHash,
      );
      if (!isMatch) {
        this.securityAudit.log({
          actorUserId: user.id,
          actorRole: user.platformRole,
          action: 'PASSWORD_CHANGE',
          result: 'FAILURE',
          metadata: { reason: 'wrong_current_password' },
        });
        throw new UnauthorizedException('Current password is incorrect');
      }
    }

    this.assertStrongPassword(dto.newPassword, user.platformRole);
    const passwordHash = await bcrypt.hash(dto.newPassword, 10);
    await this.authRepository.updatePasswordHash(user.id, passwordHash);
    await this.authRepository.revokeRefreshTokensForUser(user.id);

    this.securityAudit.log({
      actorUserId: user.id,
      actorRole: user.platformRole,
      action: hadPassword ? 'PASSWORD_CHANGE' : 'PASSWORD_SET',
      result: 'SUCCESS',
    });

    const tokens = await this.generateTokens(user.id, user.platformRole);
    return {
      message: hadPassword
        ? 'Password changed successfully'
        : 'Password set successfully',
      data: tokens.data,
    };
  }

  async sendStepUpOtp(
    userId: string,
    purpose: StepUpPurpose,
    via: StepUpVia = 'PHONE',
  ) {
    const user = await this.authRepository.findUserById(userId);
    if (!user || !user.isActive) {
      throw new UnauthorizedException('Invalid credentials');
    }
    const contact = this.resolveStepUpContact(user, purpose, via);

    await this.assertOtpNotLocked(contact.target, purpose);
    const otp = await this.issueOtp(contact, purpose, user.id);
    return this.genericOtpResponse(otp);
  }

  async verifyStepUpOtp(
    userId: string,
    dto: { purpose: StepUpPurpose; otp: string; via?: StepUpVia },
  ) {
    const user = await this.authRepository.findUserById(userId);
    if (!user || !user.isActive) {
      throw new UnauthorizedException('Invalid credentials');
    }
    const contact = this.resolveStepUpContact(
      user,
      dto.purpose,
      dto.via ?? 'PHONE',
    );

    const record = await this.checkOtp(
      contact.target,
      dto.purpose,
      dto.otp,
      user.id,
    );
    await this.authRepository.markOtpVerified(record.id);
    const stepUpToken = this.signStepUpToken(user.id, dto.purpose);

    return {
      message: 'Step-up verification successful',
      data: { stepUpToken, expiresInSeconds: 5 * 60 },
    };
  }

  /**
   * Where a step-up OTP goes. PHONE (default) works for every purpose.
   * EMAIL (verified email only) is limited to CONTACT_CHANGE, so a user who
   * lost their phone, or has only an email, can still change their details;
   * bank and payout confirmations stay on the phone.
   */
  private resolveStepUpContact(
    user: {
      phone: string | null;
      email: string | null;
      isEmailVerified: boolean;
    },
    purpose: StepUpPurpose,
    via: StepUpVia,
  ): VerifiedContact {
    if (via === 'EMAIL') {
      if (purpose !== 'CONTACT_CHANGE') {
        throw new BadRequestException(
          'Email verification is only available for CONTACT_CHANGE. Use your phone.',
        );
      }
      const email = normalizeEmail(user.email);
      if (!email || !user.isEmailVerified) {
        throw domainBadRequest(
          DOMAIN_ERROR_CODES.OTP_EMAIL_MISSING,
          'A verified email is required on your profile to send a verification OTP',
        );
      }
      const contact: VerifiedContact = {
        channel: OtpChannel.EMAIL,
        target: email,
      };
      this.assertChannelAvailable(contact);
      return contact;
    }

    if (!user.phone) {
      throw domainBadRequest(
        DOMAIN_ERROR_CODES.OTP_PHONE_MISSING,
        'A phone number is required on your profile to send a verification OTP',
      );
    }
    return { channel: OtpChannel.PHONE, target: user.phone };
  }

  verifyStepUpToken(userId: string, purpose: StepUpPurpose, token: string) {
    let payload: StepUpJwtPayload;
    try {
      payload = this.jwtService.verify<StepUpJwtPayload>(token, {
        secret: this.config.getOrThrow<string>('JWT_SECRET'),
      });
    } catch {
      throw new UnauthorizedException('Invalid or expired step-up token');
    }

    if (payload.userId !== userId || payload.purpose !== purpose) {
      throw new UnauthorizedException('Invalid or expired step-up token');
    }
  }

  async googleAuth(dto: {
    googleId: string;
    email: string;
    name: string;
    avatarUrl?: string;
  }) {
    const existingByGoogle = await this.authRepository.findUserByGoogleId(
      dto.googleId,
    );

    if (existingByGoogle) {
      return this.generateTokens(
        existingByGoogle.id,
        existingByGoogle.platformRole,
      );
    }

    // TODO: Google sign-in (later): log into the existing account when the
    // email matches, since Google emails are verified.
    const existingByEmail = await this.authRepository.findUserByEmail(
      dto.email,
    );
    if (existingByEmail) {
      throw new ConflictException(
        'Email already registered with different method',
      );
    }

    const user = await this.authRepository.createUser({
      name: dto.name,
      email: dto.email,
      googleId: dto.googleId,
      provider: 'GOOGLE',
    });

    // TODO: Google sign-in (later): when dto.avatarUrl is set, queue a job that
    // downloads it and saves it as the user's profile photo (media_links,
    // entityType USER, context PROFILE_PHOTO). Only on account creation or
    // first link when the user has no photo, so an uploaded or removed photo
    // is never overwritten. users.avatarUrl no longer exists.

    return this.generateTokens(user.id, user.platformRole);
  }

  async refresh(dto: { refreshToken: string }) {
    const refreshTokenHash = this.hashToken(dto.refreshToken);
    const stored = await this.authRepository.findRefreshToken(refreshTokenHash);
    if (!stored) {
      this.securityAudit.log({
        action: 'TOKEN_REFRESH',
        result: 'FAILURE',
        metadata: { reason: 'invalid' },
      });
      throw new UnauthorizedException('Invalid refresh token');
    }

    if (stored.expiresAt < new Date()) {
      this.securityAudit.log({
        actorUserId: stored.userId,
        action: 'TOKEN_REFRESH',
        result: 'FAILURE',
        metadata: { reason: 'expired' },
      });
      throw new UnauthorizedException('Refresh token expired');
    }

    await this.authRepository.revokeRefreshToken(stored.id);

    const user = await this.authRepository.findUserById(stored.userId);
    if (!user || !user.isActive) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    const session = await this.rbacService.buildAuthSession(user.id);
    const accessToken = this.signAccessToken(user.id, user.platformRole);
    const refreshToken = uuid();
    await this.authRepository.rotateRefreshToken(stored.id, {
      userId: user.id,
      token: this.hashToken(refreshToken),
      expiresAt: this.getRefreshTokenExpiry(),
    });

    return {
      message: 'Authentication successful',
      data: { accessToken, refreshToken, session },
    };
  }

  async getSession(user: AuthenticatedUser) {
    const session = await this.rbacService.buildAuthSession(user.userId, {
      isImpersonating: user.isImpersonation ?? false,
    });
    return {
      message: 'Session fetched successfully',
      data: session,
    };
  }

  async logout(dto: { refreshToken: string }) {
    const stored = await this.authRepository.findRefreshToken(
      this.hashToken(dto.refreshToken),
    );
    if (!stored) {
      return { message: 'Logged out successfully', data: null };
    }

    await this.authRepository.revokeRefreshToken(stored.id);
    this.securityAudit.log({
      actorUserId: stored.userId,
      action: 'LOGOUT',
      result: 'SUCCESS',
    });
    return { message: 'Logged out successfully', data: null };
  }

  async listContexts(userId: string) {
    const user = await this.authRepository.findUserById(userId);
    if (!user || !user.isActive) {
      throw new UnauthorizedException('Invalid token');
    }

    const context = await this.rbacService.resolveRequestContext(
      user.id,
      user.platformRole,
    );

    return {
      message: 'Context fetched successfully',
      data: context ? [context] : [],
    };
  }

  /** Exactly one of phone or email, normalized. */
  private resolveContact(dto: {
    phone?: string;
    email?: string;
  }): VerifiedContact {
    const rawPhone = dto.phone?.trim();
    const rawEmail = dto.email?.trim();
    if (Boolean(rawPhone) === Boolean(rawEmail)) {
      throw new BadRequestException('Provide exactly one of email or phone');
    }

    if (rawPhone) {
      const phone = normalizePhone(rawPhone);
      if (!phone) {
        throw new BadRequestException('Invalid phone number');
      }
      return { channel: OtpChannel.PHONE, target: phone };
    }

    return { channel: OtpChannel.EMAIL, target: normalizeEmail(rawEmail)! };
  }

  private findUserByContact(contact: VerifiedContact) {
    return contact.channel === OtpChannel.PHONE
      ? this.authRepository.findUserByPhone(contact.target)
      : this.authRepository.findUserByEmail(contact.target);
  }

  /**
   * Email OTP has no real delivery yet (StubEmailSender). Outside production
   * the code comes back in the response; in production the channel is off.
   */
  private assertChannelAvailable(contact: VerifiedContact) {
    if (
      contact.channel === OtpChannel.EMAIL &&
      !this.emailSender.isAvailable()
    ) {
      throw new DomainException(
        HttpStatus.SERVICE_UNAVAILABLE,
        DOMAIN_ERROR_CODES.EMAIL_OTP_UNAVAILABLE,
        'Email OTP is not available yet. Use your phone number.',
      );
    }
  }

  private wrongLaneError() {
    return domainForbidden(
      DOMAIN_ERROR_CODES.WRONG_LOGIN_LANE,
      'Use the dashboard login for this account',
    );
  }

  private assertCustomerCanUseOtpLogin(user: ContactUser) {
    if (!user.isActive) {
      throw new ForbiddenException('This account is deactivated');
    }
    if (user.platformRole !== PlatformRole.CUSTOMER) {
      throw this.wrongLaneError();
    }
  }

  /**
   * TODO: allow email reset for dashboard accounts once real email delivery
   * exists. Until then an undelivered email must not reset an admin password.
   */
  private assertEmailResetAllowed(
    contact: VerifiedContact,
    platformRole: PlatformRole,
  ) {
    if (
      contact.channel === OtpChannel.EMAIL &&
      platformRole !== PlatformRole.CUSTOMER
    ) {
      throw new BadRequestException(
        'Email password reset is only available for customer accounts for now. Use your phone number.',
      );
    }
  }

  private contactTakenMessage(contact: VerifiedContact) {
    return contact.channel === OtpChannel.PHONE
      ? 'This phone number is linked to another account'
      : 'This email is linked to another account';
  }

  /** Soft-deleted users keep their phone/email (unique constraint). */
  private async assertContactNotHeldByDeletedUser(contact: VerifiedContact) {
    if (await this.authRepository.isContactHeldByDeletedUser(contact)) {
      throw domainConflict(
        DOMAIN_ERROR_CODES.CONTACT_ALREADY_LINKED,
        contact.channel === OtpChannel.PHONE
          ? 'This phone number belongs to a deleted account. Contact support.'
          : 'This email belongs to a deleted account. Contact support.',
      );
    }
  }

  private async assertContactFree(contact: VerifiedContact, userId: string) {
    const owner = await this.findUserByContact(contact);
    if (owner && owner.id !== userId) {
      throw domainConflict(
        DOMAIN_ERROR_CODES.CONTACT_ALREADY_LINKED,
        this.contactTakenMessage(contact),
      );
    }
    if (!owner) {
      await this.assertContactNotHeldByDeletedUser(contact);
    }
  }

  private async getContactChangeUser(actor: AuthenticatedUser) {
    if (actor.isImpersonation) {
      throw new ForbiddenException(
        'Contact details cannot be changed while impersonating',
      );
    }
    const user = await this.authRepository.findUserById(actor.userId);
    if (!user || !user.isActive) {
      throw new UnauthorizedException('Invalid credentials');
    }
    return user;
  }

  /**
   * Same value already verified: nothing to do. Replacing a verified value
   * needs a CONTACT_CHANGE step-up token, so a stolen session cannot swap the
   * phone that bank-account and payout step-up OTPs go to.
   */
  private assertContactChangeAllowed(
    user: {
      id: string;
      phone: string | null;
      email: string | null;
      isPhoneVerified: boolean;
      isEmailVerified: boolean;
    },
    contact: VerifiedContact,
    stepUpToken?: string,
  ) {
    const isPhone = contact.channel === OtpChannel.PHONE;
    const current = isPhone ? user.phone : normalizeEmail(user.email);
    const isCurrentVerified = isPhone
      ? user.isPhoneVerified
      : user.isEmailVerified;

    if (!current || !isCurrentVerified) {
      return;
    }

    if (current === contact.target) {
      throw new BadRequestException(
        isPhone
          ? 'This phone number is already verified on your account'
          : 'This email is already verified on your account',
      );
    }

    if (!stepUpToken) {
      throw domainBadRequest(
        DOMAIN_ERROR_CODES.STEP_UP_REQUIRED,
        'Changing a verified phone or email needs a stepUpToken. Get one with POST /auth/step-up/send and /auth/step-up/verify (purpose CONTACT_CHANGE, via PHONE or EMAIL).',
      );
    }
    this.verifyStepUpToken(user.id, 'CONTACT_CHANGE', stepUpToken);
  }

  private async issueOtp(
    contact: VerifiedContact,
    purpose: string,
    userId?: string,
  ) {
    const scopedUserId = USER_SCOPED_OTP_PURPOSES.includes(purpose)
      ? userId
      : undefined;
    const otp = randomInt(100000, 1000000).toString();
    const otpHash = await bcrypt.hash(otp, 10);

    await this.authRepository.invalidateUnverifiedOtps(
      contact.target,
      purpose,
      scopedUserId,
    );
    await this.authRepository.createOtp({
      target: contact.target,
      channel: contact.channel,
      otp: otpHash,
      purpose,
      expiresAt: new Date(Date.now() + OTP_TTL_MS),
      userId,
    });

    const label = STEP_UP_PURPOSES.includes(purpose)
      ? 'verification OTP'
      : 'OTP';
    const text = `Your YouConstruct ${label} is ${otp}. It expires in 5 minutes.`;

    if (contact.channel === OtpChannel.PHONE) {
      await this.smsSender.send({ to: contact.target, body: text });
    } else {
      // TODO: real delivery via Twilio email (see StubEmailSender).
      await this.emailSender.send({
        to: contact.target,
        subject: 'Your YouConstruct OTP',
        text,
      });
    }

    return otp;
  }

  /** Lockout, lookup, expiry and hash check. Does not mark the OTP used. */
  private async checkOtp(
    target: string,
    purpose: string,
    otp: string,
    userId?: string,
  ) {
    await this.assertOtpNotLocked(target, purpose);

    const scopedUserId = USER_SCOPED_OTP_PURPOSES.includes(purpose)
      ? userId
      : undefined;
    const record = await this.authRepository.findLatestOtp(
      target,
      purpose,
      scopedUserId,
    );

    if (!record) {
      throw new BadRequestException('OTP not found');
    }

    if (record.expiresAt < new Date()) {
      throw new BadRequestException('OTP has expired');
    }

    const isMatch = await bcrypt.compare(otp, record.otp);
    if (!isMatch) {
      await this.authRepository.incrementOtpAttempts(record.id);
      this.securityAudit.log({
        actorUserId: scopedUserId,
        action: 'OTP_VERIFY',
        result: 'FAILURE',
        metadata: { target, purpose },
      });
      throw new BadRequestException('Invalid OTP');
    }

    return record;
  }

  private async assertOtpNotLocked(target: string, purpose: string) {
    const failures = await this.authRepository.countRecentOtpFailures(
      target,
      purpose,
      OTP_LOCKOUT_WINDOW_MS,
    );
    if (failures >= OTP_MAX_FAILURES) {
      this.securityAudit.log({
        action: 'OTP_LOCKOUT',
        result: 'FAILURE',
        metadata: { target, purpose, failures },
      });
      throw new BadRequestException('Too many OTP attempts. Try again later.');
    }
  }

  private genericOtpResponse(otp?: string, extra?: Record<string, unknown>) {
    const exposeOtp = this.config.get<string>('AUTH_EXPOSE_OTP_IN_RESPONSE');
    const nodeEnv = this.config.get<string>('NODE_ENV') ?? 'development';
    const flag = (exposeOtp ?? 'true').toLowerCase();
    const shouldExpose =
      nodeEnv !== 'production' &&
      flag !== 'false' &&
      flag !== '0' &&
      flag !== 'no';

    const data = {
      ...extra,
      ...(shouldExpose && otp ? { otp } : {}),
    };

    return {
      message: 'OTP sent successfully',
      data: Object.keys(data).length > 0 ? data : null,
    };
  }

  private assertStrongPassword(password: string, platformRole: PlatformRole) {
    if (platformRole === PlatformRole.CUSTOMER) {
      if (password.length < 8) {
        throw new BadRequestException('Password must be at least 8 characters');
      }
      return;
    }

    const strong =
      password.length >= 12 &&
      /[A-Z]/.test(password) &&
      /[a-z]/.test(password) &&
      /\d/.test(password) &&
      /[^A-Za-z0-9]/.test(password);

    if (!strong) {
      throw new BadRequestException(
        'Dashboard password must be at least 12 characters and include upper, lower, number, and symbol',
      );
    }
  }

  private async authenticateWithPassword(input: {
    email?: string;
    phone?: string;
    password: string;
  }) {
    const user = input.email
      ? await this.authRepository.findUserByEmail(input.email)
      : input.phone
        ? await this.authRepository.findUserByPhone(input.phone)
        : null;

    if (!user || !user.isActive || !user.passwordHash) {
      this.securityAudit.log({
        action: 'LOGIN',
        result: 'FAILURE',
        metadata: {
          email: input.email,
          phone: input.phone,
          reason: 'invalid_credentials',
        },
      });
      throw new UnauthorizedException('Invalid credentials');
    }

    const isMatch = await bcrypt.compare(input.password, user.passwordHash);
    if (!isMatch) {
      this.securityAudit.log({
        actorUserId: user.id,
        actorRole: user.platformRole,
        action: 'LOGIN',
        result: 'FAILURE',
        metadata: { reason: 'invalid_credentials' },
      });
      throw new UnauthorizedException('Invalid credentials');
    }

    return user;
  }

  async issueTokensForUser(userId: string, platformRole: PlatformRole) {
    return this.generateTokens(userId, platformRole);
  }

  /** Decodes an access token without throwing. Returns null if absent or invalid. */
  decodeAccessTokenOptional(rawToken: string): JwtPayload | null {
    try {
      return this.jwtService.verify<JwtPayload>(rawToken);
    } catch {
      return null;
    }
  }

  private async generateTokens(
    userId: string,
    platformRole: PlatformRole,
    extra?: { isNewUser: boolean },
  ) {
    const session = await this.rbacService.buildAuthSession(userId);
    const accessToken = this.signAccessToken(userId, platformRole);
    const refreshToken = uuid();

    await this.authRepository.createRefreshToken({
      userId,
      token: this.hashToken(refreshToken),
      expiresAt: this.getRefreshTokenExpiry(),
    });

    return {
      message: 'Authentication successful',
      data: {
        accessToken,
        refreshToken,
        session,
        ...extra,
      },
    };
  }

  private signAccessToken(userId: string, platformRole: PlatformRole) {
    const payload: JwtPayload = {
      userId,
      platformRole,
    };

    return this.jwtService.sign(payload, {
      expiresIn: this.config.getOrThrow<string>(
        'JWT_ACCESS_EXPIRES_IN',
      ) as JwtSignOptions['expiresIn'],
    });
  }

  private signStepUpToken(userId: string, purpose: StepUpPurpose) {
    const payload: StepUpJwtPayload = { userId, purpose };
    return this.jwtService.sign(payload, {
      expiresIn: STEP_UP_EXPIRES_IN,
      secret: this.config.getOrThrow<string>('JWT_SECRET'),
    });
  }

  private hashToken(token: string) {
    return createHash('sha256').update(token).digest('hex');
  }

  private getRefreshTokenExpiry() {
    return new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  }
}
