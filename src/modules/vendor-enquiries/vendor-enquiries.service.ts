import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  MediaContext,
  MediaEntityType,
  MediaOwnerType,
  NotificationEventType,
  PermissionScope,
  VendorEnquiryStatus,
} from '../../../generated/prisma/client.js';
import { DOMAIN_ERROR_CODES } from '../../common/errors/domain-error-code';
import {
  domainBadRequest,
  domainForbidden,
} from '../../common/errors/domain-exception';
import type { AuthenticatedUser } from '../../common/types/auth-user.type';
import { withCityAndState } from '../../common/utils/city.util';
import { formatMoney } from '../../common/utils/money.util';
import { paginationMeta } from '../../common/utils/pagination.util';
import { LocationsService } from '../locations/locations.service';
import { MediaService, type MediaAttachment } from '../media/media.service';
import { NotificationEmitterService } from '../notifications/notification-emitter.service';
import { PERMISSIONS } from '../rbac/permissions.constants';
import { RbacService } from '../rbac/rbac.service';
import { SecurityAuditService } from '../rbac/security-audit.service';
import { CreateVendorEnquiryDto } from './dto/create-vendor-enquiry.dto';
import {
  RemoveVendorEnquiryDto,
  SelectVendorDto,
  SendQuotationDto,
} from './dto/vendor-enquiry-actions.dto';
import {
  AdminVendorEnquiryFiltersDto,
  CustomerVendorEnquiryFiltersDto,
  VendorInboxFiltersDto,
  VendorSummaryFiltersDto,
} from './dto/vendor-enquiry-filters.dto';
import {
  DAILY_ENQUIRY_LIMIT,
  VendorInboxStatus,
} from './vendor-enquiries.constants';
import {
  VendorEnquiriesRepository,
  type EnquiryWithVendors,
  type InboxRow,
} from './vendor-enquiries.repository';

const DAY_MS = 24 * 60 * 60 * 1000;

type Quotation = Pick<
  InboxRow,
  'id' | 'quotedAmount' | 'quotationNote' | 'quotedAt'
>;

@Injectable()
export class VendorEnquiriesService {
  private readonly logger = new Logger(VendorEnquiriesService.name);

  constructor(
    private readonly repo: VendorEnquiriesRepository,
    private readonly mediaService: MediaService,
    private readonly locationsService: LocationsService,
    private readonly notifications: NotificationEmitterService,
    private readonly rbacService: RbacService,
    private readonly securityAudit: SecurityAuditService,
  ) {}

  // ── Customer ───────────────────────────────────────────────────────────────

  async create(
    customerId: string,
    dto: CreateVendorEnquiryDto,
    images: Express.Multer.File[],
  ) {
    if (!dto.details && images.length === 0) {
      throw domainBadRequest(
        DOMAIN_ERROR_CODES.ENQUIRY_DETAILS_REQUIRED,
        'Add a photo or describe what you need',
      );
    }
    const customer = await this.repo.findCustomer(customerId);
    if (!customer) throw new NotFoundException('User not found');

    await Promise.all([
      this.assertVendorsAvailable(dto.vendorIds),
      this.assertWithinDailyLimit(customerId),
      this.locationsService.resolveLocation(
        { cityId: dto.cityId, pincode: dto.pincode },
        null,
      ),
    ]);

    const id = randomUUID();
    const mediaIds = await this.uploadImages(customerId, id, images);
    try {
      await this.repo.create(
        {
          id,
          customerId,
          contactName: customer.name,
          contactPhone: dto.phone,
          details: dto.details || null,
          addressLine: dto.addressLine || null,
          cityId: dto.cityId,
          pincode: dto.pincode,
        },
        dto.vendorIds,
        mediaIds,
      );
    } catch (error: unknown) {
      await this.discardFiles(mediaIds);
      throw error;
    }

    void this.notifyVendors(dto.vendorIds, id, {
      eventType: NotificationEventType.VENDOR_ENQUIRY_RECEIVED,
      title: 'New enquiry',
      body: 'A customer has asked you for a quotation. Open the app to view it.',
    });

    return {
      message: 'Enquiry sent successfully',
      data: await this.loadForCustomer(customerId, id),
    };
  }

  async listForCustomer(
    customerId: string,
    filters: CustomerVendorEnquiryFiltersDto,
  ) {
    const { items, total } = await this.repo.findForCustomer(
      customerId,
      filters,
    );
    return {
      message: 'Enquiries fetched successfully',
      data: await this.toListItems(items),
      meta: paginationMeta(filters.page ?? 1, filters.limit ?? 20, total),
    };
  }

  async getForCustomer(customerId: string, id: string) {
    return {
      message: 'Enquiry fetched successfully',
      data: await this.loadForCustomer(customerId, id),
    };
  }

  /** Final: locks every quotation, and there is no way to undo it. */
  async selectVendor(customerId: string, id: string, dto: SelectVendorDto) {
    const enquiry = await this.findOrThrow(id, customerId);
    this.assertOpen(enquiry.status);
    const chosen = enquiry.recipients.find(
      (recipient) => recipient.vendor.id === dto.vendorId,
    );
    if (!chosen?.quotedAt) {
      throw domainBadRequest(
        DOMAIN_ERROR_CODES.QUOTATION_REQUIRED,
        'You can only select a vendor who has sent you a quotation',
      );
    }
    if (!(await this.repo.selectVendor(id, customerId, dto.vendorId))) {
      throw this.notOpenError();
    }

    const updated = await this.findOrThrow(id, customerId);
    void this.notifyVendors([dto.vendorId], id, {
      eventType: NotificationEventType.VENDOR_QUOTATION_SELECTED,
      title: 'You were selected',
      body: 'A customer has selected your quotation. Open the app to view it.',
    });
    const otherVendorIds = updated.recipients
      .filter((recipient) => recipient.quotedAt && !recipient.selectedAt)
      .map((recipient) => recipient.vendor.id);
    void this.notifyVendors(otherVendorIds, id, {
      eventType: NotificationEventType.VENDOR_QUOTATION_NOT_SELECTED,
      title: 'Another vendor was selected',
      body: 'A customer has selected another vendor for an enquiry you quoted on.',
    });

    return {
      message: 'Vendor selected successfully',
      data: await this.toDetail(updated),
    };
  }

  async close(customerId: string, id: string) {
    const enquiry = await this.findOrThrow(id, customerId);
    this.assertOpen(enquiry.status);
    if (!(await this.repo.close(id, customerId))) throw this.notOpenError();
    return {
      message: 'Enquiry closed successfully',
      data: await this.loadForCustomer(customerId, id),
    };
  }

  // ── Vendor ─────────────────────────────────────────────────────────────────

  async listForVendor(vendorId: string, filters: VendorInboxFiltersDto) {
    const { items, total } = await this.repo.findInbox(vendorId, filters);
    return {
      message: 'Enquiries fetched successfully',
      data: await this.toInboxItems(items),
      meta: paginationMeta(filters.page ?? 1, filters.limit ?? 20, total),
    };
  }

  async getForVendor(vendorId: string, id: string) {
    const row = await this.findInboxItemOrThrow(vendorId, id);
    const [data] = await this.toInboxItems([row]);
    return { message: 'Enquiry fetched successfully', data };
  }

  async sendQuotation(
    vendorId: string,
    userId: string,
    id: string,
    dto: SendQuotationDto,
    file: Express.Multer.File | undefined,
  ) {
    const row = await this.findInboxItemOrThrow(vendorId, id);
    const approved = await this.repo.findApprovedVendors([vendorId]);
    if (approved.length === 0) {
      throw domainForbidden(
        DOMAIN_ERROR_CODES.VENDOR_NOT_APPROVED,
        'Your store must be approved before sending quotations',
      );
    }
    this.assertOpen(row.enquiry.status);

    const media = file
      ? await this.mediaService.uploadPrivateDocument(
          userId,
          this.ownedBy(userId),
          file,
          `vendor-enquiries/${id}/quotations/${vendorId}`,
        )
      : null;
    const newFileIds = media ? [media.id] : [];

    let saved: Awaited<ReturnType<VendorEnquiriesRepository['saveQuotation']>>;
    try {
      saved = await this.repo.saveQuotation({
        enquiryId: id,
        vendorId,
        amount: dto.amount,
        note: dto.note || null,
        fileMediaId: media?.id,
      });
    } catch (error: unknown) {
      await this.discardFiles(newFileIds);
      throw error;
    }
    if (!saved) {
      await this.discardFiles(newFileIds);
      throw this.notOpenError();
    }
    await this.discardFiles(saved.replacedMediaIds);
    if (saved.isFirst) void this.notifyCustomerOfQuotation(id);

    const { data } = await this.getForVendor(vendorId, id);
    return { message: 'Quotation sent successfully', data };
  }

  // ── Admin ──────────────────────────────────────────────────────────────────

  async listForAdmin(filters: AdminVendorEnquiryFiltersDto) {
    this.assertDateRange(filters);
    const { items, total } = await this.repo.findForAdmin(filters);
    const list = await this.toListItems(items);
    return {
      message: 'Enquiries fetched successfully',
      data: list.map((item, index) => ({
        ...item,
        customerId: items[index].customerId,
      })),
      meta: paginationMeta(filters.page ?? 1, filters.limit ?? 20, total),
    };
  }

  async getForAdmin(id: string) {
    return {
      message: 'Enquiry fetched successfully',
      data: await this.loadForAdmin(id),
    };
  }

  async getVendorSummary(filters: VendorSummaryFiltersDto) {
    this.assertDateRange(filters);
    const { counts, won, vendors, total } =
      await this.repo.summarizeByVendor(filters);
    const vendorById = new Map(vendors.map((vendor) => [vendor.id, vendor]));
    const wonById = new Map(
      won.map((row) => [row.vendorId, row._sum.quotedAmount]),
    );
    return {
      message: 'Vendor summary fetched successfully',
      data: counts.map((row) => ({
        vendor: vendorById.get(row.vendorId) ?? null,
        receivedCount: row._count._all,
        quotedCount: row._count.quotedAt,
        selectedCount: row._count.selectedAt,
        selectedValue: formatMoney(wonById.get(row.vendorId) ?? 0),
      })),
      meta: paginationMeta(filters.page ?? 1, filters.limit ?? 20, total),
    };
  }

  async remove(
    admin: AuthenticatedUser,
    id: string,
    dto: RemoveVendorEnquiryDto,
  ) {
    const { customerId } = await this.findOrThrow(id);
    if (!(await this.repo.remove(id, admin.userId, dto.removalReason))) {
      throw domainBadRequest(
        DOMAIN_ERROR_CODES.ENQUIRY_INVALID_STATUS,
        'Enquiry is already removed',
      );
    }

    this.securityAudit.log({
      actorUserId: admin.userId,
      actorRole: admin.platformRole,
      action: 'VENDOR_ENQUIRY_REMOVE',
      result: 'SUCCESS',
      targetType: 'vendorEnquiry',
      targetId: id,
      metadata: { reason: dto.removalReason },
    });
    this.notifications.emit({
      userId: customerId,
      eventType: NotificationEventType.VENDOR_ENQUIRY_REMOVED,
      title: 'Enquiry removed',
      body: dto.removalReason,
      data: { enquiryId: id },
    });

    return {
      message: 'Enquiry removed successfully',
      data: await this.loadForAdmin(id),
    };
  }

  // ── Checks ─────────────────────────────────────────────────────────────────

  private async assertVendorsAvailable(vendorIds: string[]) {
    const vendors = await this.repo.findApprovedVendors(vendorIds);
    const available = new Set(vendors.map((vendor) => vendor.id));
    const missing = vendorIds.filter((id) => !available.has(id));
    if (missing.length > 0) {
      throw domainBadRequest(
        DOMAIN_ERROR_CODES.ENQUIRY_VENDOR_UNAVAILABLE,
        'Some of the vendors you picked are not available',
        missing.map((id) => ({
          field: 'vendorIds',
          id,
          message: 'Vendor is not available',
        })),
      );
    }
  }

  private async assertWithinDailyLimit(customerId: string) {
    const count = await this.repo.countCreatedSince(
      customerId,
      new Date(Date.now() - DAY_MS),
    );
    if (count >= DAILY_ENQUIRY_LIMIT) {
      throw domainBadRequest(
        DOMAIN_ERROR_CODES.ENQUIRY_DAILY_LIMIT_REACHED,
        `You can send at most ${DAILY_ENQUIRY_LIMIT} enquiries in 24 hours`,
      );
    }
  }

  private assertOpen(status: VendorEnquiryStatus) {
    if (status !== VendorEnquiryStatus.OPEN) throw this.notOpenError();
  }

  private notOpenError() {
    return domainBadRequest(
      DOMAIN_ERROR_CODES.ENQUIRY_INVALID_STATUS,
      'This enquiry is no longer open',
    );
  }

  private assertDateRange({ from, to }: { from?: string; to?: string }) {
    if (from && to && new Date(from) >= new Date(to)) {
      throw new BadRequestException('"from" must be before "to"');
    }
  }

  private async findOrThrow(id: string, customerId?: string) {
    const enquiry = await this.repo.findOne(id, customerId);
    if (!enquiry) throw new NotFoundException('Enquiry not found');
    return enquiry;
  }

  private async findInboxItemOrThrow(vendorId: string, id: string) {
    const row = await this.repo.findInboxItem(vendorId, id);
    if (!row) throw new NotFoundException('Enquiry not found');
    return row;
  }

  // ── Files ──────────────────────────────────────────────────────────────────

  /** User-owned, so files stay out of store libraries and storage plans. */
  private ownedBy(userId: string) {
    return { ownerType: MediaOwnerType.USER, ownerId: userId };
  }

  /** All or nothing: if one photo is rejected, the others are discarded. */
  private async uploadImages(
    customerId: string,
    enquiryId: string,
    images: Express.Multer.File[],
  ) {
    const results = await Promise.allSettled(
      images.map((image) =>
        this.mediaService.uploadPrivateDocument(
          customerId,
          this.ownedBy(customerId),
          image,
          `vendor-enquiries/${enquiryId}/photos`,
          true,
        ),
      ),
    );
    const mediaIds = results.flatMap((result) =>
      result.status === 'fulfilled' ? [result.value.id] : [],
    );
    const failed = results.find((result) => result.status === 'rejected');
    if (failed) {
      await this.discardFiles(mediaIds);
      throw failed.reason;
    }
    return mediaIds;
  }

  /** Never throws: a leftover private file must not fail the request. */
  private async discardFiles(mediaIds: string[]) {
    try {
      await this.mediaService.discardUnlinkedMedia(mediaIds);
    } catch (error: unknown) {
      this.logFailure('Enquiry file cleanup', error);
    }
  }

  // ── Responses ──────────────────────────────────────────────────────────────

  private async loadForCustomer(customerId: string, id: string) {
    return this.toDetail(await this.findOrThrow(id, customerId));
  }

  private async loadForAdmin(id: string) {
    const enquiry = await this.findOrThrow(id);
    return {
      ...(await this.toDetail(enquiry)),
      customerId: enquiry.customerId,
    };
  }

  private async toListItems(items: EnquiryWithVendors[]) {
    const photos = await this.mediaService.getAttachmentsForEntities(
      MediaEntityType.VENDOR_ENQUIRY,
      items.map((item) => item.id),
    );
    return items.map((item) => {
      const images = photos.get(item.id) ?? [];
      const selected = item.recipients.find((row) => row.selectedAt);
      return {
        ...this.toEnquiry(item),
        coverImage: images[0] ?? null,
        imageCount: images.length,
        vendorCount: item.recipients.length,
        quotationCount: item.recipients.filter((row) => row.quotedAt).length,
        selectedVendor: selected
          ? {
              id: selected.vendor.id,
              businessName: selected.vendor.businessName,
              slug: selected.vendor.slug,
              amount: this.toAmount(selected.quotedAmount),
              selectedAt: selected.selectedAt,
            }
          : null,
      };
    });
  }

  private async toDetail(item: EnquiryWithVendors) {
    const [photos, files, logos] = await Promise.all([
      this.mediaService.getAttachmentsForEntities(
        MediaEntityType.VENDOR_ENQUIRY,
        [item.id],
      ),
      this.mediaService.getAttachmentsForEntities(
        MediaEntityType.VENDOR_QUOTATION,
        item.recipients.map((row) => row.id),
      ),
      this.mediaService.getContextFilesForEntities(
        MediaEntityType.VENDOR_PROFILE,
        item.recipients.map((row) => row.vendor.id),
        MediaContext.LOGO,
      ),
    ]);
    return {
      ...this.toEnquiry(item),
      images: photos.get(item.id) ?? [],
      vendors: item.recipients.map((row) => ({
        vendor: {
          ...withCityAndState(row.vendor),
          logo: logos.get(row.vendor.id) ?? null,
        },
        quotation: this.toQuotation(row, files),
        isSelected: row.selectedAt !== null,
        selectedAt: row.selectedAt,
      })),
    };
  }

  private async toInboxItems(rows: InboxRow[]) {
    const [photos, files] = await Promise.all([
      this.mediaService.getAttachmentsForEntities(
        MediaEntityType.VENDOR_ENQUIRY,
        rows.map((row) => row.enquiry.id),
      ),
      this.mediaService.getAttachmentsForEntities(
        MediaEntityType.VENDOR_QUOTATION,
        rows.map((row) => row.id),
      ),
    ]);
    return rows.map((row) => ({
      id: row.enquiry.id,
      status: this.toInboxStatus(row),
      details: row.enquiry.details,
      contact: this.toContact(row.enquiry),
      images: photos.get(row.enquiry.id) ?? [],
      quotation: this.toQuotation(row, files),
      createdAt: row.enquiry.createdAt,
    }));
  }

  private toInboxStatus(row: InboxRow): VendorInboxStatus {
    if (row.enquiry.status === VendorEnquiryStatus.CLOSED) {
      return VendorInboxStatus.CLOSED;
    }
    if (row.enquiry.status === VendorEnquiryStatus.VENDOR_SELECTED) {
      return row.selectedAt
        ? VendorInboxStatus.SELECTED
        : VendorInboxStatus.NOT_SELECTED;
    }
    return row.quotedAt ? VendorInboxStatus.QUOTED : VendorInboxStatus.NEW;
  }

  private toEnquiry(item: EnquiryWithVendors) {
    return {
      id: item.id,
      status: item.status,
      details: item.details,
      contact: this.toContact(item),
      closedAt: item.closedAt,
      removedAt: item.removedAt,
      removalReason: item.removalReason,
      createdAt: item.createdAt,
    };
  }

  private toContact(item: InboxRow['enquiry']) {
    return withCityAndState({
      name: item.contactName,
      phone: item.contactPhone,
      addressLine: item.addressLine,
      pincode: item.pincode,
      city: item.city,
    });
  }

  private toQuotation(row: Quotation, files: Map<string, MediaAttachment[]>) {
    if (!row.quotedAt) return null;
    return {
      amount: this.toAmount(row.quotedAmount),
      note: row.quotationNote,
      file: files.get(row.id)?.[0] ?? null,
      quotedAt: row.quotedAt,
    };
  }

  private toAmount(amount: InboxRow['quotedAmount']) {
    return amount === null ? null : formatMoney(amount);
  }

  // ── Notifications (never throw: the change is already saved) ───────────────

  /** Store owners and staff who manage enquiries. No contact details in the text. */
  private async notifyVendors(
    vendorIds: string[],
    enquiryId: string,
    message: { eventType: NotificationEventType; title: string; body: string },
  ) {
    if (vendorIds.length === 0) return;
    try {
      const [ownerIds, memberIds] = await Promise.all([
        this.repo.findVendorOwnerIds(vendorIds),
        this.rbacService.findMemberUserIds(
          PermissionScope.VENDOR,
          vendorIds,
          PERMISSIONS.VENDOR.ENQUIRIES_MANAGE,
        ),
      ]);
      for (const userId of new Set([...ownerIds, ...memberIds])) {
        this.notifications.emit({ userId, ...message, data: { enquiryId } });
      }
    } catch (error: unknown) {
      this.logFailure('Enquiry notification', error);
    }
  }

  private async notifyCustomerOfQuotation(enquiryId: string) {
    try {
      const { customerId } = await this.findOrThrow(enquiryId);
      this.notifications.emit({
        userId: customerId,
        eventType: NotificationEventType.VENDOR_QUOTATION_RECEIVED,
        title: 'New quotation',
        body: 'A vendor has sent you a quotation. Open the app to view it.',
        data: { enquiryId },
      });
    } catch (error: unknown) {
      this.logFailure('Quotation notification', error);
    }
  }

  private logFailure(what: string, error: unknown) {
    const message = error instanceof Error ? error.message : 'unknown';
    this.logger.error(`${what} failed: ${message}`);
  }
}
