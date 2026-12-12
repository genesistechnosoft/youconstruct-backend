import { Injectable } from '@nestjs/common';
import {
  EnquiryStatus,
  PermissionScope,
  Prisma,
  ProfessionalOnboardingStatus,
  RoleKind,
  TeamMemberStatus,
} from '../../../generated/prisma/client.js';
import { DOMAIN_ERROR_CODES } from '../../common/errors/domain-error-code';
import { domainConflict } from '../../common/errors/domain-exception';
import { paginate } from '../../common/utils/pagination.util';
import { PrismaService } from '../../prisma/prisma.service';
import { PERMISSIONS } from '../rbac/permissions.constants';
import {
  AdminEnquiryFiltersDto,
  CustomerEnquiryFiltersDto,
  EnquiryFiltersDto,
} from './dto/enquiry-filters.dto';

const ENQUIRY_SELECT = {
  id: true,
  name: true,
  email: true,
  phone: true,
  city: true,
  budgetRange: true,
  message: true,
  status: true,
  contactedAt: true,
  closedAt: true,
  createdAt: true,
} as const;

const PROFESSIONAL_SUMMARY = {
  select: { id: true, displayName: true, slug: true },
} as const;

const CUSTOMER_ENQUIRY_SELECT = {
  id: true,
  phone: true,
  city: true,
  budgetRange: true,
  message: true,
  status: true,
  createdAt: true,
  professional: PROFESSIONAL_SUMMARY,
} as const;

const ADMIN_ENQUIRY_SELECT = {
  ...ENQUIRY_SELECT,
  customerId: true,
  professional: PROFESSIONAL_SUMMARY,
} as const;

@Injectable()
export class EnquiriesRepository {
  constructor(private readonly prisma: PrismaService) {}

  findApprovedProfessional(id: string) {
    return this.prisma.professionalProfile.findFirst({
      where: {
        id,
        onboardingStatus: ProfessionalOnboardingStatus.APPROVED,
        deletedAt: null,
      },
      select: { id: true, userId: true },
    });
  }

  /** Active team members (owner included) who may manage enquiries. */
  async findManagerUserIds(professionalId: string) {
    const members = await this.prisma.teamMember.findMany({
      where: {
        scope: PermissionScope.PROFESSIONAL,
        scopeEntityId: professionalId,
        status: TeamMemberStatus.ACTIVE,
        deletedAt: null,
        user: { isActive: true, deletedAt: null },
        customRole: {
          deletedAt: null,
          OR: [
            { kind: RoleKind.OWNER },
            {
              rolePermissions: {
                some: {
                  permission: {
                    scope: PermissionScope.PROFESSIONAL,
                    key: PERMISSIONS.PROFESSIONAL.ENQUIRIES_MANAGE,
                  },
                },
              },
            },
          ],
        },
      },
      select: { userId: true },
    });
    return members.map((member) => member.userId);
  }

  findCustomer(id: string) {
    return this.prisma.user.findFirst({
      where: { id, deletedAt: null },
      select: { name: true, email: true },
    });
  }

  findPending(customerId: string, professionalId: string) {
    return this.prisma.professionalEnquiry.findFirst({
      where: {
        customerId,
        professionalId,
        status: EnquiryStatus.NEW,
        deletedAt: null,
      },
      select: { id: true },
    });
  }

  async create(data: Prisma.ProfessionalEnquiryUncheckedCreateInput) {
    try {
      return await this.prisma.professionalEnquiry.create({
        data,
        select: CUSTOMER_ENQUIRY_SELECT,
      });
    } catch (error: unknown) {
      // Two concurrent sends: the partial unique index rejects the second.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw domainConflict(
          DOMAIN_ERROR_CODES.ENQUIRY_ALREADY_PENDING,
          'You already have a pending enquiry with this professional',
        );
      }
      throw error;
    }
  }

  async findForCustomer(
    customerId: string,
    filters: CustomerEnquiryFiltersDto,
  ) {
    const where = { customerId, deletedAt: null };
    const [items, total] = await Promise.all([
      this.prisma.professionalEnquiry.findMany({
        where,
        select: CUSTOMER_ENQUIRY_SELECT,
        orderBy: { createdAt: 'desc' },
        ...paginate(filters.page, filters.limit),
      }),
      this.prisma.professionalEnquiry.count({ where }),
    ]);
    return { items, total };
  }

  async findForProfessional(
    professionalId: string,
    filters: EnquiryFiltersDto,
  ) {
    const where: Prisma.ProfessionalEnquiryWhereInput = {
      professionalId,
      deletedAt: null,
      ...(filters.status && { status: filters.status }),
    };
    const [items, total] = await Promise.all([
      this.prisma.professionalEnquiry.findMany({
        where,
        select: ENQUIRY_SELECT,
        orderBy: { createdAt: 'desc' },
        ...paginate(filters.page, filters.limit),
      }),
      this.prisma.professionalEnquiry.count({ where }),
    ]);
    return { items, total };
  }

  findOneForProfessional(id: string, professionalId: string) {
    return this.prisma.professionalEnquiry.findFirst({
      where: { id, professionalId, deletedAt: null },
      select: ENQUIRY_SELECT,
    });
  }

  /** Returns false if the enquiry left the allowed statuses in the meantime. */
  async transition(
    id: string,
    from: EnquiryStatus[],
    data: Prisma.ProfessionalEnquiryUpdateManyMutationInput,
  ) {
    const { count } = await this.prisma.professionalEnquiry.updateMany({
      where: { id, status: { in: from }, deletedAt: null },
      data,
    });
    return count > 0;
  }

  async findForAdmin(filters: AdminEnquiryFiltersDto) {
    const where: Prisma.ProfessionalEnquiryWhereInput = {
      deletedAt: null,
      ...(filters.status && { status: filters.status }),
      ...(filters.professionalId && {
        professionalId: filters.professionalId,
      }),
    };
    const [items, total] = await Promise.all([
      this.prisma.professionalEnquiry.findMany({
        where,
        select: ADMIN_ENQUIRY_SELECT,
        orderBy: { createdAt: 'desc' },
        ...paginate(filters.page, filters.limit),
      }),
      this.prisma.professionalEnquiry.count({ where }),
    ]);
    return { items, total };
  }
}
