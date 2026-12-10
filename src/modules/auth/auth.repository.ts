import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  OtpChannel,
  PlatformRole,
  Prisma,
} from '../../../generated/prisma/client.js';
import { DOMAIN_ERROR_CODES } from '../../common/errors/domain-error-code';
import { domainConflict } from '../../common/errors/domain-exception';
import { PrismaService } from '../../prisma/prisma.service';

export type VerifiedContact =
  | { channel: typeof OtpChannel.PHONE; target: string }
  | { channel: typeof OtpChannel.EMAIL; target: string };

@Injectable()
export class AuthRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Case-insensitive so older mixed-case rows still match lowercase input. */
  findUserByEmail(email: string) {
    return this.prisma.user.findFirst({
      where: {
        email: { equals: email, mode: 'insensitive' },
        deletedAt: null,
      },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        platformRole: true,
        passwordHash: true,
        isActive: true,
        isEmailVerified: true,
        isPhoneVerified: true,
        provider: true,
      },
    });
  }

  findUserByPhone(phone: string) {
    return this.prisma.user.findFirst({
      where: { phone, deletedAt: null },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        platformRole: true,
        passwordHash: true,
        isActive: true,
        isEmailVerified: true,
        isPhoneVerified: true,
        provider: true,
      },
    });
  }

  /**
   * Whether a soft-deleted user still holds this phone/email. The unique
   * constraint covers deleted rows, so the value cannot be reused.
   */
  async isContactHeldByDeletedUser(contact: VerifiedContact) {
    const where: Prisma.UserWhereInput =
      contact.channel === OtpChannel.PHONE
        ? { phone: contact.target }
        : { email: { equals: contact.target, mode: 'insensitive' } };
    const row = await this.prisma.user.findFirst({
      where: { ...where, deletedAt: { not: null } },
      select: { id: true },
    });
    return Boolean(row);
  }

  findUserByGoogleId(googleId: string) {
    return this.prisma.user.findFirst({
      where: { googleId, deletedAt: null },
      select: {
        id: true,
        name: true,
        email: true,
        platformRole: true,
        isActive: true,
        provider: true,
      },
    });
  }

  findUserById(id: string) {
    return this.prisma.user.findFirst({
      where: { id, deletedAt: null },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        platformRole: true,
        isActive: true,
        provider: true,
        isEmailVerified: true,
        isPhoneVerified: true,
        avatarUrl: true,
        fcmToken: true,
        updatedAt: true,
      },
    });
  }

  findUserWithPasswordById(id: string) {
    return this.prisma.user.findFirst({
      where: { id, deletedAt: null },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        platformRole: true,
        passwordHash: true,
        isActive: true,
        updatedAt: true,
      },
    });
  }

  async createUser(data: {
    name: string;
    email?: string;
    phone?: string;
    passwordHash?: string;
    platformRole?: PlatformRole;
    provider?: string;
    googleId?: string;
    avatarUrl?: string;
    isEmailVerified?: boolean;
    isPhoneVerified?: boolean;
  }) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: data as Prisma.UserCreateInput,
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            platformRole: true,
            provider: true,
          },
        });

        if (user.platformRole === PlatformRole.VENDOR) {
          await tx.vendorProfile.create({
            data: {
              userId: user.id,
              businessName: user.name,
            },
            select: { id: true },
          });
        }

        return user;
      });
    } catch (error) {
      this.handlePrismaError(error);
    }
  }

  createRefreshToken(data: {
    userId: string;
    token: string;
    expiresAt: Date;
    deviceInfo?: string;
    ipAddress?: string;
  }) {
    return this.prisma.refreshToken.create({
      data,
      select: { id: true, userId: true, expiresAt: true },
    });
  }

  findRefreshToken(token: string) {
    return this.prisma.refreshToken.findFirst({
      where: { token, revokedAt: null },
      select: { id: true, userId: true, expiresAt: true },
    });
  }

  revokeRefreshToken(id: string) {
    return this.prisma.refreshToken.update({
      where: { id },
      data: { revokedAt: new Date() },
      select: { id: true },
    });
  }

  revokeRefreshTokensForUser(userId: string) {
    return this.prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  rotateRefreshToken(
    currentTokenId: string,
    nextToken: {
      userId: string;
      token: string;
      expiresAt: Date;
      deviceInfo?: string;
      ipAddress?: string;
    },
  ) {
    return this.prisma.$transaction([
      this.prisma.refreshToken.update({
        where: { id: currentTokenId },
        data: { revokedAt: new Date() },
        select: { id: true },
      }),
      this.prisma.refreshToken.create({
        data: nextToken,
        select: { id: true },
      }),
    ]);
  }

  markContactVerified(userId: string, channel: OtpChannel) {
    return this.prisma.user.update({
      where: { id: userId },
      data:
        channel === OtpChannel.PHONE
          ? { isPhoneVerified: true }
          : { isEmailVerified: true },
      select: { id: true },
    });
  }

  /** Sets (or replaces) the user's phone/email and marks it verified. */
  async setVerifiedContact(userId: string, contact: VerifiedContact) {
    try {
      return await this.prisma.user.update({
        where: { id: userId },
        data:
          contact.channel === OtpChannel.PHONE
            ? { phone: contact.target, isPhoneVerified: true }
            : { email: contact.target, isEmailVerified: true },
        select: {
          id: true,
          email: true,
          phone: true,
          isEmailVerified: true,
          isPhoneVerified: true,
        },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw domainConflict(
          DOMAIN_ERROR_CODES.CONTACT_ALREADY_LINKED,
          contact.channel === OtpChannel.PHONE
            ? 'This phone number is linked to another account'
            : 'This email is linked to another account',
        );
      }
      this.handlePrismaError(error);
    }
  }

  updatePasswordHash(userId: string, passwordHash: string) {
    return this.prisma.user.update({
      where: { id: userId },
      data: { passwordHash },
      select: { id: true },
    });
  }

  createOtp(data: {
    target: string;
    channel: OtpChannel;
    otp: string;
    purpose: string;
    expiresAt: Date;
    userId?: string;
  }) {
    return this.prisma.otpVerification.create({
      data,
      select: { id: true },
    });
  }

  /** Pass userId to only match OTPs issued to that user (LINK, step-up). */
  findLatestOtp(target: string, purpose: string, userId?: string) {
    return this.prisma.otpVerification.findFirst({
      where: {
        target,
        purpose,
        verifiedAt: null,
        ...(userId ? { userId } : {}),
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        userId: true,
        otp: true,
        expiresAt: true,
        attempts: true,
      },
    });
  }

  /**
   * Sum failed attempts across recent unverified OTP rows for lockout
   * that cannot be reset by requesting a new OTP.
   */
  async countRecentOtpFailures(
    target: string,
    purpose: string,
    windowMs = 15 * 60 * 1000,
  ) {
    const since = new Date(Date.now() - windowMs);
    const rows = await this.prisma.otpVerification.findMany({
      where: {
        target,
        purpose,
        createdAt: { gte: since },
      },
      select: { attempts: true },
    });

    return rows.reduce((sum, row) => sum + row.attempts, 0);
  }

  /** Pass userId to only expire that user's pending OTPs for the target. */
  invalidateUnverifiedOtps(target: string, purpose: string, userId?: string) {
    return this.prisma.otpVerification.updateMany({
      where: {
        target,
        purpose,
        verifiedAt: null,
        ...(userId ? { userId } : {}),
      },
      data: { expiresAt: new Date(0) },
    });
  }

  markOtpVerified(id: string) {
    return this.prisma.otpVerification.update({
      where: { id },
      data: { verifiedAt: new Date() },
      select: { id: true },
    });
  }

  incrementOtpAttempts(id: string) {
    return this.prisma.otpVerification.update({
      where: { id },
      data: { attempts: { increment: 1 } },
      select: { id: true },
    });
  }

  private handlePrismaError(error: unknown): never {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      throw new ConflictException('User already exists');
    }

    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2025'
    ) {
      throw new NotFoundException('User not found');
    }

    throw error;
  }
}
