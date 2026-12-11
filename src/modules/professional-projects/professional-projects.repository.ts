import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Prisma,
  ProfessionalContentStatus,
} from '../../../generated/prisma/client.js';
import { paginate } from '../../common/utils/pagination.util';
import { PrismaService } from '../../prisma/prisma.service';
import { PROFESSIONAL_CONTENT_TRANSITIONS } from '../professionals/professional-status.util';
import { ProjectFiltersDto } from './dto/project-filters.dto';

const PROJECT_SELECT = {
  id: true,
  professionalId: true,
  title: true,
  description: true,
  location: true,
  areaSqft: true,
  budgetRange: true,
  completionYear: true,
  status: true,
  isActive: true,
  sortOrder: true,
  rejectionReason: true,
  removalReason: true,
  submittedAt: true,
  reviewedAt: true,
  approvedAt: true,
  removedAt: true,
  createdAt: true,
  updatedAt: true,
  deletedAt: true,
} as const;

const ADMIN_PROJECT_SELECT = {
  ...PROJECT_SELECT,
  professional: {
    select: {
      id: true,
      displayName: true,
      slug: true,
      user: {
        select: { id: true, name: true, email: true },
      },
    },
  },
} as const;

@Injectable()
export class ProfessionalProjectsRepository {
  constructor(private readonly prisma: PrismaService) {}

  findById(id: string) {
    return this.prisma.professionalProject.findFirst({
      where: { id, deletedAt: null },
      select: PROJECT_SELECT,
    });
  }

  findByIdForAdmin(id: string) {
    return this.prisma.professionalProject.findFirst({
      where: { id, deletedAt: null },
      select: ADMIN_PROJECT_SELECT,
    });
  }

  findByIdAndOwner(id: string, professionalId: string) {
    return this.prisma.professionalProject.findFirst({
      where: { id, professionalId, deletedAt: null },
      select: PROJECT_SELECT,
    });
  }

  async findForProfessional(
    professionalId: string,
    filters: ProjectFiltersDto,
  ) {
    const { skip, take } = paginate(filters.page, filters.limit);

    const where: Prisma.ProfessionalProjectWhereInput = {
      professionalId,
      deletedAt: null,
      ...(filters.status && { status: filters.status }),
      ...(filters.isActive !== undefined && { isActive: filters.isActive }),
      ...(filters.search && {
        title: { contains: filters.search, mode: 'insensitive' },
      }),
    };

    const [items, total] = await Promise.all([
      this.prisma.professionalProject.findMany({
        where,
        select: PROJECT_SELECT,
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
        skip,
        take,
      }),
      this.prisma.professionalProject.count({ where }),
    ]);

    return { items, total };
  }

  async findForAdmin(filters: ProjectFiltersDto) {
    const { skip, take } = paginate(filters.page, filters.limit);

    const where: Prisma.ProfessionalProjectWhereInput = {
      deletedAt: null,
      ...(filters.status && { status: filters.status }),
      ...(filters.isActive !== undefined && { isActive: filters.isActive }),
      ...(filters.search && {
        title: { contains: filters.search, mode: 'insensitive' },
      }),
    };

    const [items, total] = await Promise.all([
      this.prisma.professionalProject.findMany({
        where,
        select: ADMIN_PROJECT_SELECT,
        orderBy: { submittedAt: 'desc' },
        skip,
        take,
      }),
      this.prisma.professionalProject.count({ where }),
    ]);

    return { items, total };
  }

  countNonDeleted(professionalId: string) {
    return this.prisma.professionalProject.count({
      where: { professionalId, deletedAt: null },
    });
  }

  /** Next sortOrder for a professional: new projects go to the end of the list. */
  async findNextSortOrder(professionalId: string) {
    const result = await this.prisma.professionalProject.aggregate({
      where: { professionalId, deletedAt: null },
      _max: { sortOrder: true },
    });
    return (result._max.sortOrder ?? -1) + 1;
  }

  /**
   * Moves one project to `targetIndex` in the professional's list (0-based,
   * clamped to the end). Other projects shift by one. sortOrder is rewritten
   * as 0..n-1 so gaps left by deleted projects are closed; only rows whose
   * value changes are updated.
   */
  moveToPosition(
    professionalId: string,
    projectId: string,
    targetIndex: number,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.professionalProject.findMany({
        where: { professionalId, deletedAt: null },
        select: { id: true, sortOrder: true },
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
      });

      const fromIndex = rows.findIndex((r) => r.id === projectId);
      if (fromIndex === -1) throw new NotFoundException('Project not found');

      const [moved] = rows.splice(fromIndex, 1);
      rows.splice(Math.min(targetIndex, rows.length), 0, moved);

      await Promise.all(
        rows
          .map((row, index) => ({ row, index }))
          .filter(({ row, index }) => row.sortOrder !== index)
          .map(({ row, index }) =>
            tx.professionalProject.update({
              where: { id: row.id },
              data: { sortOrder: index },
              select: { id: true },
            }),
          ),
      );

      return tx.professionalProject.findFirst({
        where: { id: projectId },
        select: PROJECT_SELECT,
      });
    });
  }

  create(professionalId: string, data: Prisma.ProfessionalProjectCreateInput) {
    return this.prisma.professionalProject.create({
      data: {
        ...data,
        professional: { connect: { id: professionalId } },
      },
      select: PROJECT_SELECT,
    });
  }

  update(id: string, data: Prisma.ProfessionalProjectUpdateInput) {
    return this.prisma.professionalProject.update({
      where: { id },
      data,
      select: PROJECT_SELECT,
    });
  }

  softDelete(id: string) {
    return this.prisma.professionalProject.update({
      where: { id },
      data: { deletedAt: new Date() },
      select: { id: true },
    });
  }

  /**
   * Compare-and-set status transition.
   * Uses `updateMany` with `where: { id, status: { in: allowedFrom } }`.
   * count === 0 means the project was not in an allowed state → ConflictException.
   * REMOVED is terminal: it has no allowed transitions and can never be left.
   */
  async updateWithTransition(
    id: string,
    toStatus: ProfessionalContentStatus,
    extraData: Prisma.ProfessionalProjectUpdateInput = {},
  ) {
    const allowedFrom = Object.entries(PROFESSIONAL_CONTENT_TRANSITIONS)
      .filter(([, targets]) => targets.includes(toStatus))
      .map(([from]) => from as ProfessionalContentStatus);

    if (allowedFrom.length === 0) {
      throw new ConflictException(`No transitions lead to status ${toStatus}`);
    }

    const { count } = await this.prisma.professionalProject.updateMany({
      where: {
        id,
        deletedAt: null,
        status: { in: allowedFrom },
      },
      data: {
        status: toStatus,
        ...extraData,
      },
    });

    if (count === 0) {
      // Could be not-found or wrong current status — load to distinguish
      const project = await this.findById(id);
      if (!project) throw new NotFoundException('Project not found');
      throw new ConflictException(
        `Cannot transition project from ${project.status} to ${toStatus}`,
      );
    }

    return this.prisma.professionalProject.findFirst({
      where: { id },
      select: PROJECT_SELECT,
    });
  }

  approve(id: string) {
    return this.updateWithTransition(id, ProfessionalContentStatus.APPROVED, {
      approvedAt: new Date(),
      reviewedAt: new Date(),
      rejectionReason: null,
    });
  }

  reject(id: string, rejectionReason: string) {
    return this.updateWithTransition(id, ProfessionalContentStatus.REJECTED, {
      rejectionReason,
      reviewedAt: new Date(),
    });
  }

  remove(id: string, removalReason: string) {
    return this.updateWithTransition(id, ProfessionalContentStatus.REMOVED, {
      removalReason,
      removedAt: new Date(),
    });
  }
}
