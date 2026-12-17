import { Injectable } from '@nestjs/common';
import {
  PermissionScope,
  Prisma,
  ProfessionalOnboardingStatus,
} from '../../../generated/prisma/client.js';
import { paginate } from '../../common/utils/pagination.util';
import {
  CITY_WITH_STATE_SELECT,
  withCityAndState,
} from '../../common/utils/city.util';
import { PrismaService } from '../../prisma/prisma.service';
import { RbacRepository } from '../rbac/rbac.repository';
import { ProfessionalFiltersDto } from './dto/professional-filters.dto';

const PROFILE_SELECT = {
  id: true,
  userId: true,
  displayName: true,
  slug: true,
  tagline: true,
  bio: true,
  city: CITY_WITH_STATE_SELECT,
  pincode: true,
  latitude: true,
  longitude: true,
  experienceYears: true,
  websiteUrl: true,
  instagramUrl: true,
  contactPhone: true,
  address: true,
  establishedYear: true,
  projectsCompleted: true,
  onboardingStatus: true,
  isApproved: true,
  submittedAt: true,
  reviewedAt: true,
  approvedAt: true,
  rejectionReason: true,
  suspendedAt: true,
  suspensionReason: true,
  createdAt: true,
  updatedAt: true,
  categories: {
    select: {
      category: {
        select: { id: true, name: true, slug: true },
      },
    },
  },
} as const;

const ADMIN_LIST_SELECT = {
  id: true,
  userId: true,
  displayName: true,
  slug: true,
  city: CITY_WITH_STATE_SELECT,
  onboardingStatus: true,
  isApproved: true,
  submittedAt: true,
  reviewedAt: true,
  rejectionReason: true,
  createdAt: true,
  user: {
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
    },
  },
} as const;

@Injectable()
export class ProfessionalsRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rbacRepository: RbacRepository,
  ) {}

  async findByUserId(userId: string) {
    const profile = await this.prisma.professionalProfile.findFirst({
      where: { userId, deletedAt: null },
      select: PROFILE_SELECT,
    });
    return profile && withCityAndState(profile);
  }

  /** Used by post-approval routes to load a profile by its id (from activeContext). */
  async findApprovedById(id: string) {
    const profile = await this.prisma.professionalProfile.findFirst({
      where: {
        id,
        deletedAt: null,
        onboardingStatus: ProfessionalOnboardingStatus.APPROVED,
      },
      select: PROFILE_SELECT,
    });
    return profile && withCityAndState(profile);
  }

  /** Lightweight lookup for getting the userId of a profile owner. */
  findByIdForUserId(id: string) {
    return this.prisma.professionalProfile.findFirst({
      where: { id, deletedAt: null },
      select: { id: true, userId: true },
    });
  }

  async findById(id: string) {
    const profile = await this.prisma.professionalProfile.findFirst({
      where: { id, deletedAt: null },
      select: PROFILE_SELECT,
    });
    return profile && withCityAndState(profile);
  }

  async findByIdForAdmin(id: string) {
    const profile = await this.prisma.professionalProfile.findFirst({
      where: { id, deletedAt: null },
      select: {
        ...PROFILE_SELECT,
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            platformRole: true,
            isEmailVerified: true,
            isPhoneVerified: true,
            createdAt: true,
          },
        },
      },
    });
    return profile && withCityAndState(profile);
  }

  async findProfessionals(filters: ProfessionalFiltersDto) {
    const { skip, take } = paginate(filters.page, filters.limit);

    const where: Prisma.ProfessionalProfileWhereInput = {
      deletedAt: null,
      ...(filters.status && { onboardingStatus: filters.status }),
      ...(filters.search && {
        OR: [
          { displayName: { contains: filters.search, mode: 'insensitive' } },
          {
            user: {
              OR: [
                { name: { contains: filters.search, mode: 'insensitive' } },
                { email: { contains: filters.search, mode: 'insensitive' } },
              ],
            },
          },
        ],
      }),
    };

    const [items, total] = await Promise.all([
      this.prisma.professionalProfile.findMany({
        where,
        select: ADMIN_LIST_SELECT,
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
      this.prisma.professionalProfile.count({ where }),
    ]);

    return { items: items.map(withCityAndState), total };
  }

  async createProfile(userId: string, slug: string) {
    const profile = await this.prisma.professionalProfile.create({
      data: {
        userId,
        slug,
        displayName: '',
        onboardingStatus: ProfessionalOnboardingStatus.DRAFT,
        isApproved: false,
      },
      select: PROFILE_SELECT,
    });
    return withCityAndState(profile);
  }

  async updateProfile(
    id: string,
    data: Prisma.ProfessionalProfileUncheckedUpdateInput,
  ) {
    const profile = await this.prisma.professionalProfile.update({
      where: { id },
      data,
      select: PROFILE_SELECT,
    });
    return withCityAndState(profile);
  }

  async syncCategories(professionalId: string, categoryIds: string[]) {
    // Replace all category links in a transaction
    await this.prisma.$transaction([
      this.prisma.professionalProfileCategory.deleteMany({
        where: { professionalId },
      }),
      ...(categoryIds.length > 0
        ? [
            this.prisma.professionalProfileCategory.createMany({
              data: categoryIds.map((categoryId) => ({
                professionalId,
                categoryId,
              })),
            }),
          ]
        : []),
    ]);
  }

  async countCategoriesForProfile(professionalId: string) {
    return this.prisma.professionalProfileCategory.count({
      where: { professionalId },
    });
  }

  async approveProfile(id: string, userId: string) {
    // Atomically update profile status AND set up Owner RBAC in one transaction.
    // If ensureOwnerRole fails, the profile update is rolled back.
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.professionalProfile.update({
        where: { id },
        data: {
          onboardingStatus: ProfessionalOnboardingStatus.APPROVED,
          isApproved: true,
          approvedAt: new Date(),
          reviewedAt: new Date(),
          rejectionReason: null,
        },
        select: PROFILE_SELECT,
      });

      // Create Owner role + assign all PROFESSIONAL permissions + TeamMember row
      await this.rbacRepository.ensureOwnerRole(
        {
          scope: PermissionScope.PROFESSIONAL,
          scopeEntityId: id,
          userId,
        },
        tx,
      );

      return withCityAndState(updated);
    });
  }

  async rejectProfile(id: string, rejectionReason: string) {
    const profile = await this.prisma.professionalProfile.update({
      where: { id },
      data: {
        onboardingStatus: ProfessionalOnboardingStatus.REJECTED,
        rejectionReason,
        reviewedAt: new Date(),
      },
      select: PROFILE_SELECT,
    });
    return withCityAndState(profile);
  }

  async suspendProfile(id: string, suspensionReason: string) {
    const profile = await this.prisma.professionalProfile.update({
      where: { id },
      data: {
        onboardingStatus: ProfessionalOnboardingStatus.SUSPENDED,
        suspendedAt: new Date(),
        suspensionReason,
      },
      select: PROFILE_SELECT,
    });
    return withCityAndState(profile);
  }

  async reinstateProfile(id: string) {
    const profile = await this.prisma.professionalProfile.update({
      where: { id },
      data: {
        onboardingStatus: ProfessionalOnboardingStatus.APPROVED,
        suspendedAt: null,
        suspensionReason: null,
      },
      select: PROFILE_SELECT,
    });
    return withCityAndState(profile);
  }

  async submitProfile(id: string) {
    const profile = await this.prisma.professionalProfile.update({
      where: { id },
      data: {
        onboardingStatus: ProfessionalOnboardingStatus.SUBMITTED,
        submittedAt: new Date(),
      },
      select: PROFILE_SELECT,
    });
    return withCityAndState(profile);
  }

  slugExists(slug: string, excludeId?: string) {
    return this.prisma.professionalProfile.findFirst({
      where: {
        slug,
        deletedAt: null,
        ...(excludeId && { id: { not: excludeId } }),
      },
      select: { id: true },
    });
  }
}
