import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  EnquiryStatus,
  NotificationEventType,
  PermissionScope,
} from '../../../generated/prisma/client.js';
import { DOMAIN_ERROR_CODES } from '../../common/errors/domain-error-code';
import {
  domainBadRequest,
  domainConflict,
} from '../../common/errors/domain-exception';
import { paginationMeta } from '../../common/utils/pagination.util';
import { NotificationEmitterService } from '../notifications/notification-emitter.service';
import { ProfessionalsService } from '../professionals/professionals.service';
import { PERMISSIONS } from '../rbac/permissions.constants';
import { RbacService } from '../rbac/rbac.service';
import { CreateEnquiryDto } from './dto/create-enquiry.dto';
import {
  AdminEnquiryFiltersDto,
  CustomerEnquiryFiltersDto,
  EnquiryFiltersDto,
} from './dto/enquiry-filters.dto';
import { UpdateEnquiryStatusDto } from './dto/update-enquiry-status.dto';
import { EnquiriesRepository } from './enquiries.repository';

/** Target status -> statuses it may be reached from. */
const ALLOWED_FROM: Record<UpdateEnquiryStatusDto['status'], EnquiryStatus[]> =
  {
    [EnquiryStatus.CONTACTED]: [EnquiryStatus.NEW],
    [EnquiryStatus.CLOSED]: [EnquiryStatus.NEW, EnquiryStatus.CONTACTED],
  };

@Injectable()
export class EnquiriesService {
  private readonly logger = new Logger(EnquiriesService.name);

  constructor(
    private readonly repo: EnquiriesRepository,
    private readonly professionalsService: ProfessionalsService,
    private readonly notifications: NotificationEmitterService,
    private readonly rbacService: RbacService,
  ) {}

  // ── Customer ───────────────────────────────────────────────────────────────

  async create(customerId: string, dto: CreateEnquiryDto) {
    const professional = await this.repo.findApprovedProfessional(
      dto.professionalId,
    );
    if (!professional) throw new NotFoundException('Professional not found');

    if (await this.repo.findPending(customerId, professional.id)) {
      throw domainConflict(
        DOMAIN_ERROR_CODES.ENQUIRY_ALREADY_PENDING,
        'You already have a pending enquiry with this professional',
      );
    }

    const customer = await this.repo.findCustomer(customerId);
    if (!customer) throw new NotFoundException('User not found');

    const enquiry = await this.repo.create({
      professionalId: professional.id,
      customerId,
      name: customer.name,
      email: customer.email,
      phone: dto.phone,
      city: dto.city,
      budgetRange: dto.budgetRange,
      message: dto.message,
    });

    void this.notifyManagers(professional, enquiry.id);

    return { message: 'Enquiry sent successfully', data: enquiry };
  }

  async listForCustomer(
    customerId: string,
    filters: CustomerEnquiryFiltersDto,
  ) {
    const { items, total } = await this.repo.findForCustomer(
      customerId,
      filters,
    );
    return {
      message: 'Enquiries fetched successfully',
      data: items,
      meta: paginationMeta(filters.page, filters.limit, total),
    };
  }

  // ── Professional ───────────────────────────────────────────────────────────

  /** Read-only — allowed while SUSPENDED. */
  async listForProfessional(
    professionalId: string,
    filters: EnquiryFiltersDto,
  ) {
    const { items, total } = await this.repo.findForProfessional(
      professionalId,
      filters,
    );
    return {
      message: 'Enquiries fetched successfully',
      data: items,
      meta: paginationMeta(filters.page, filters.limit, total),
    };
  }

  /** Read-only — allowed while SUSPENDED. */
  async getForProfessional(professionalId: string, id: string) {
    const enquiry = await this.findOwnedOrThrow(professionalId, id);
    return { message: 'Enquiry fetched successfully', data: enquiry };
  }

  async updateStatus(
    professionalId: string,
    id: string,
    dto: UpdateEnquiryStatusDto,
  ) {
    await this.professionalsService.requireApprovedProfile(professionalId);
    await this.findOwnedOrThrow(professionalId, id);

    const isUpdated = await this.repo.transition(id, ALLOWED_FROM[dto.status], {
      status: dto.status,
      ...(dto.status === EnquiryStatus.CONTACTED
        ? { contactedAt: new Date() }
        : { closedAt: new Date() }),
    });
    if (!isUpdated) {
      throw domainBadRequest(
        DOMAIN_ERROR_CODES.ENQUIRY_INVALID_STATUS,
        `Enquiry cannot be marked ${dto.status} from its current status`,
      );
    }

    return {
      message: 'Enquiry status updated successfully',
      data: await this.findOwnedOrThrow(professionalId, id),
    };
  }

  // ── Admin ──────────────────────────────────────────────────────────────────

  async listForAdmin(filters: AdminEnquiryFiltersDto) {
    const { items, total } = await this.repo.findForAdmin(filters);
    return {
      message: 'Enquiries fetched successfully',
      data: items,
      meta: paginationMeta(filters.page, filters.limit, total),
    };
  }

  /** Never throws: the enquiry is already saved. */
  private async notifyManagers(
    professional: { id: string; userId: string },
    enquiryId: string,
  ) {
    try {
      const managerIds = await this.rbacService.findMemberUserIds(
        PermissionScope.PROFESSIONAL,
        [professional.id],
        PERMISSIONS.PROFESSIONAL.ENQUIRIES_MANAGE,
      );
      for (const userId of new Set([professional.userId, ...managerIds])) {
        // No contact details in the body: it may go out over SMS.
        this.notifications.emit({
          userId,
          eventType: NotificationEventType.ENQUIRY_RECEIVED,
          title: 'New enquiry',
          body: 'A customer has sent you an enquiry. Open the app to view it.',
          data: { enquiryId },
        });
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'unknown';
      this.logger.error(`Enquiry notification failed: ${message}`);
    }
  }

  private async findOwnedOrThrow(professionalId: string, id: string) {
    const enquiry = await this.repo.findOneForProfessional(id, professionalId);
    if (!enquiry) throw new NotFoundException('Enquiry not found');
    return enquiry;
  }
}
