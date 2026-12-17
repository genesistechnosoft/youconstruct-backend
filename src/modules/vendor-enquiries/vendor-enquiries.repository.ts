import { Injectable } from '@nestjs/common';
import {
  MediaContext,
  MediaEntityType,
  Prisma,
  VendorEnquiryStatus,
  VendorOnboardingStatus,
} from '../../../generated/prisma/client.js';
import { CITY_WITH_STATE_SELECT } from '../../common/utils/city.util';
import { paginate } from '../../common/utils/pagination.util';
import { PrismaService } from '../../prisma/prisma.service';
import { MediaRepository } from '../media/media.repository';
import {
  AdminVendorEnquiryFiltersDto,
  CustomerVendorEnquiryFiltersDto,
  VendorInboxFiltersDto,
  VendorSummaryFiltersDto,
} from './dto/vendor-enquiry-filters.dto';
import { VendorInboxStatus } from './vendor-enquiries.constants';

const QUOTATION_SELECT = {
  id: true,
  quotedAmount: true,
  quotationNote: true,
  quotedAt: true,
  selectedAt: true,
} as const;

const ENQUIRY_SELECT = {
  id: true,
  status: true,
  details: true,
  contactName: true,
  contactPhone: true,
  addressLine: true,
  pincode: true,
  city: CITY_WITH_STATE_SELECT,
  closedAt: true,
  removedAt: true,
  removalReason: true,
  createdAt: true,
} as const;

/** For the customer and admins: every picked vendor, lowest price first. */
const ENQUIRY_WITH_VENDORS_SELECT = {
  ...ENQUIRY_SELECT,
  customerId: true,
  recipients: {
    select: {
      ...QUOTATION_SELECT,
      vendor: {
        select: {
          id: true,
          businessName: true,
          slug: true,
          city: CITY_WITH_STATE_SELECT,
        },
      },
    },
    orderBy: [
      { quotedAmount: { sort: 'asc', nulls: 'last' } },
      { createdAt: 'asc' },
      { id: 'asc' },
    ],
  },
} satisfies Prisma.VendorEnquirySelect;

/** For a vendor: the enquiry and their own quotation, nothing about others. */
const INBOX_SELECT = {
  ...QUOTATION_SELECT,
  enquiry: { select: ENQUIRY_SELECT },
} as const;

const INBOX_WHERE: Record<
  VendorInboxStatus,
  Prisma.VendorEnquiryRecipientWhereInput
> = {
  [VendorInboxStatus.NEW]: {
    quotedAt: null,
    enquiry: { status: VendorEnquiryStatus.OPEN },
  },
  [VendorInboxStatus.QUOTED]: {
    quotedAt: { not: null },
    enquiry: { status: VendorEnquiryStatus.OPEN },
  },
  [VendorInboxStatus.SELECTED]: {
    selectedAt: { not: null },
    enquiry: { status: VendorEnquiryStatus.VENDOR_SELECTED },
  },
  [VendorInboxStatus.NOT_SELECTED]: {
    selectedAt: null,
    enquiry: { status: VendorEnquiryStatus.VENDOR_SELECTED },
  },
  [VendorInboxStatus.CLOSED]: {
    enquiry: { status: VendorEnquiryStatus.CLOSED },
  },
};

export type EnquiryWithVendors = Prisma.VendorEnquiryGetPayload<{
  select: typeof ENQUIRY_WITH_VENDORS_SELECT;
}>;
export type InboxRow = Prisma.VendorEnquiryRecipientGetPayload<{
  select: typeof INBOX_SELECT;
}>;

@Injectable()
export class VendorEnquiriesRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mediaRepository: MediaRepository,
  ) {}

  findApprovedVendors(ids: string[]) {
    return this.prisma.vendorProfile.findMany({
      where: {
        id: { in: ids },
        isApproved: true,
        onboardingStatus: VendorOnboardingStatus.APPROVED,
        deletedAt: null,
      },
      select: { id: true },
    });
  }

  async findVendorOwnerIds(ids: string[]) {
    const vendors = await this.prisma.vendorProfile.findMany({
      where: { id: { in: ids }, deletedAt: null },
      select: { userId: true },
    });
    return vendors.map((vendor) => vendor.userId);
  }

  findCustomer(id: string) {
    return this.prisma.user.findFirst({
      where: { id, deletedAt: null },
      select: { name: true },
    });
  }

  countCreatedSince(customerId: string, since: Date) {
    return this.prisma.vendorEnquiry.count({
      where: { customerId, createdAt: { gte: since } },
    });
  }

  create(
    data: Omit<Prisma.VendorEnquiryUncheckedCreateInput, 'recipients'> & {
      id: string;
    },
    vendorIds: string[],
    mediaIds: string[],
  ) {
    return this.prisma.$transaction(async (tx) => {
      await tx.vendorEnquiry.create({
        data: {
          ...data,
          recipients: { create: vendorIds.map((vendorId) => ({ vendorId })) },
        },
        select: { id: true },
      });
      await this.mediaRepository.replaceContextLinks(
        tx,
        MediaEntityType.VENDOR_ENQUIRY,
        data.id,
        MediaContext.GALLERY,
        mediaIds,
      );
    });
  }

  findForCustomer(
    customerId: string,
    filters: CustomerVendorEnquiryFiltersDto,
  ) {
    return this.findPage(
      { customerId, ...(filters.status && { status: filters.status }) },
      filters,
    );
  }

  findForAdmin(filters: AdminVendorEnquiryFiltersDto) {
    const conditions: Prisma.VendorEnquiryWhereInput[] = [];
    if (filters.vendorId) {
      conditions.push({ recipients: { some: { vendorId: filters.vendorId } } });
    }
    if (filters.selectedVendorId) {
      conditions.push({
        recipients: {
          some: {
            vendorId: filters.selectedVendorId,
            selectedAt: { not: null },
          },
        },
      });
    }
    if (filters.search) {
      const contains = {
        contains: filters.search,
        mode: Prisma.QueryMode.insensitive,
      };
      conditions.push({
        OR: [
          { contactName: contains },
          { contactPhone: contains },
          { recipients: { some: { vendor: { businessName: contains } } } },
        ],
      });
    }
    return this.findPage(
      {
        createdAt: this.createdBetween(filters),
        ...(filters.status && { status: filters.status }),
        AND: conditions,
      },
      filters,
    );
  }

  /** Pass customerId to only find that customer's enquiry. */
  findOne(id: string, customerId?: string) {
    return this.prisma.vendorEnquiry.findFirst({
      where: { id, ...(customerId && { customerId }) },
      select: ENQUIRY_WITH_VENDORS_SELECT,
    });
  }

  async findInbox(vendorId: string, filters: VendorInboxFiltersDto) {
    const where: Prisma.VendorEnquiryRecipientWhereInput = {
      vendorId,
      ...(filters.status
        ? INBOX_WHERE[filters.status]
        : { enquiry: { status: { not: VendorEnquiryStatus.REMOVED } } }),
    };
    const [items, total] = await Promise.all([
      this.prisma.vendorEnquiryRecipient.findMany({
        where,
        select: INBOX_SELECT,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        ...paginate(filters.page, filters.limit),
      }),
      this.prisma.vendorEnquiryRecipient.count({ where }),
    ]);
    return { items, total };
  }

  findInboxItem(vendorId: string, enquiryId: string) {
    return this.prisma.vendorEnquiryRecipient.findFirst({
      where: {
        vendorId,
        enquiryId,
        enquiry: { status: { not: VendorEnquiryStatus.REMOVED } },
      },
      select: INBOX_SELECT,
    });
  }

  /** False if the enquiry is no longer open or the vendor has not quoted. */
  selectVendor(id: string, customerId: string, vendorId: string) {
    return this.prisma.$transaction(async (tx) => {
      // Row lock: waits for a quotation being saved, and blocks later ones.
      const enquiry = await tx.vendorEnquiry.updateMany({
        where: {
          id,
          customerId,
          status: VendorEnquiryStatus.OPEN,
          recipients: { some: { vendorId, quotedAt: { not: null } } },
        },
        data: { status: VendorEnquiryStatus.VENDOR_SELECTED },
      });
      if (enquiry.count === 0) return false;

      await tx.vendorEnquiryRecipient.update({
        where: { enquiryId_vendorId: { enquiryId: id, vendorId } },
        data: { selectedAt: new Date() },
        select: { id: true },
      });
      return true;
    });
  }

  /** Null if the enquiry is no longer open. */
  saveQuotation(input: {
    enquiryId: string;
    vendorId: string;
    amount: number;
    note: string | null;
    fileMediaId?: string;
  }) {
    const { enquiryId, vendorId, fileMediaId } = input;
    return this.prisma.$transaction(async (tx) => {
      // Row lock: the price cannot change while the customer is selecting.
      const enquiry = await tx.vendorEnquiry.updateMany({
        where: { id: enquiryId, status: VendorEnquiryStatus.OPEN },
        data: { updatedAt: new Date() },
      });
      if (enquiry.count === 0) return null;

      const key = { enquiryId_vendorId: { enquiryId, vendorId } };
      const previous = await tx.vendorEnquiryRecipient.findUniqueOrThrow({
        where: key,
        select: { id: true, quotedAt: true },
      });
      await tx.vendorEnquiryRecipient.update({
        where: key,
        data: {
          quotedAmount: new Prisma.Decimal(input.amount),
          quotationNote: input.note,
          quotedAt: new Date(),
        },
        select: { id: true },
      });

      const isFirst = previous.quotedAt === null;
      if (!fileMediaId) return { isFirst, replacedMediaIds: [] };

      const oldLinks = await tx.mediaLink.findMany({
        where: {
          entityType: MediaEntityType.VENDOR_QUOTATION,
          entityId: previous.id,
          deletedAt: null,
        },
        select: { mediaId: true },
      });
      await this.mediaRepository.replaceContextLinks(
        tx,
        MediaEntityType.VENDOR_QUOTATION,
        previous.id,
        MediaContext.GALLERY,
        [fileMediaId],
      );
      return { isFirst, replacedMediaIds: oldLinks.map((l) => l.mediaId) };
    });
  }

  /** False if the enquiry is no longer open. */
  async close(id: string, customerId: string) {
    const { count } = await this.prisma.vendorEnquiry.updateMany({
      where: { id, customerId, status: VendorEnquiryStatus.OPEN },
      data: { status: VendorEnquiryStatus.CLOSED, closedAt: new Date() },
    });
    return count > 0;
  }

  /** False if it was already removed. */
  async remove(id: string, removedByUserId: string, removalReason: string) {
    const { count } = await this.prisma.vendorEnquiry.updateMany({
      where: { id, status: { not: VendorEnquiryStatus.REMOVED } },
      data: {
        status: VendorEnquiryStatus.REMOVED,
        removedAt: new Date(),
        removedByUserId,
        removalReason,
      },
    });
    return count > 0;
  }

  /** Counts per vendor, most work won first. Removed enquiries are left out. */
  async summarizeByVendor(filters: VendorSummaryFiltersDto) {
    const where: Prisma.VendorEnquiryRecipientWhereInput = {
      enquiry: {
        status: { not: VendorEnquiryStatus.REMOVED },
        createdAt: this.createdBetween(filters),
      },
    };
    const [counts, total] = await Promise.all([
      this.prisma.vendorEnquiryRecipient.groupBy({
        by: ['vendorId'],
        where,
        _count: { _all: true, quotedAt: true, selectedAt: true },
        orderBy: [
          { _count: { selectedAt: 'desc' } },
          { _count: { quotedAt: 'desc' } },
          { vendorId: 'asc' },
        ],
        ...paginate(filters.page, filters.limit),
      }),
      this.prisma.vendorProfile.count({
        where: { enquiries: { some: where } },
      }),
    ]);

    const vendorIds = counts.map((row) => row.vendorId);
    const [won, vendors] = await Promise.all([
      this.prisma.vendorEnquiryRecipient.groupBy({
        by: ['vendorId'],
        where: {
          ...where,
          vendorId: { in: vendorIds },
          selectedAt: { not: null },
        },
        _sum: { quotedAmount: true },
      }),
      this.prisma.vendorProfile.findMany({
        where: { id: { in: vendorIds } },
        select: { id: true, businessName: true, slug: true },
      }),
    ]);
    return { counts, won, vendors, total };
  }

  private async findPage(
    where: Prisma.VendorEnquiryWhereInput,
    { page, limit }: { page?: number; limit?: number },
  ) {
    const [items, total] = await Promise.all([
      this.prisma.vendorEnquiry.findMany({
        where,
        select: ENQUIRY_WITH_VENDORS_SELECT,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        ...paginate(page, limit),
      }),
      this.prisma.vendorEnquiry.count({ where }),
    ]);
    return { items, total };
  }

  private createdBetween({ from, to }: { from?: string; to?: string }) {
    return {
      ...(from && { gte: new Date(from) }),
      ...(to && { lt: new Date(to) }),
    };
  }
}
