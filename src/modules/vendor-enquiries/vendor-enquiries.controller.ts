import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  UploadedFile,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { memoryStorage } from 'multer';
import { PermissionScope } from '../../../generated/prisma/client.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { RequireActiveContext } from '../../common/decorators/require-active-context.decorator';
import { PlatformRole, Roles } from '../../common/decorators/roles.decorator';
import type { AuthenticatedUser } from '../../common/types/auth-user.type';
import { requireVendorEntityId } from '../../common/utils/active-context.util';
import { PERMISSIONS } from '../rbac/permissions.constants';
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
  ENQUIRY_IMAGE_MAX_BYTES,
  MAX_IMAGES_PER_ENQUIRY,
  QUOTATION_FILE_MAX_BYTES,
} from './vendor-enquiries.constants';
import { VendorEnquiriesService } from './vendor-enquiries.service';

@ApiTags('Customer - Vendor Enquiries')
@Controller('customer/vendor-enquiries')
@Roles(PlatformRole.CUSTOMER)
@ApiBearerAuth()
export class CustomerVendorEnquiriesController {
  constructor(private readonly service: VendorEnquiriesService) {}

  @Post()
  @HttpCode(201)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @UseInterceptors(
    FilesInterceptor('images', MAX_IMAGES_PER_ENQUIRY, {
      storage: memoryStorage(),
      limits: { fileSize: ENQUIRY_IMAGE_MAX_BYTES },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'Ask vendors for quotations (up to 5 photos in `images`)',
  })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateVendorEnquiryDto,
    @UploadedFiles() images: Express.Multer.File[] | undefined,
  ) {
    return this.service.create(user.userId, dto, images ?? []);
  }

  @Get()
  @HttpCode(200)
  @ApiOperation({ summary: 'List my enquiries to vendors' })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() filters: CustomerVendorEnquiryFiltersDto,
  ) {
    return this.service.listForCustomer(user.userId, filters);
  }

  @Get(':id')
  @HttpCode(200)
  @ApiOperation({ summary: 'Get one of my enquiries with its quotations' })
  get(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.getForCustomer(user.userId, id);
  }

  @Patch(':id/selection')
  @HttpCode(200)
  @ApiOperation({ summary: 'Select a vendor who has quoted (final)' })
  select(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SelectVendorDto,
  ) {
    return this.service.selectVendor(user.userId, id, dto);
  }

  @Patch(':id/close')
  @HttpCode(200)
  @ApiOperation({ summary: 'Close an enquiry without selecting a vendor' })
  close(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.close(user.userId, id);
  }
}

@ApiTags('Vendor - Enquiries')
@Controller('vendor/enquiries')
@Roles(PlatformRole.VENDOR)
@RequireActiveContext(PermissionScope.VENDOR)
@ApiBearerAuth()
export class VendorEnquiriesController {
  constructor(private readonly service: VendorEnquiriesService) {}

  @Get()
  @HttpCode(200)
  @Permissions(PERMISSIONS.VENDOR.ENQUIRIES_MANAGE)
  @ApiOperation({ summary: 'List enquiries received' })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() filters: VendorInboxFiltersDto,
  ) {
    return this.service.listForVendor(requireVendorEntityId(user), filters);
  }

  @Get(':id')
  @HttpCode(200)
  @Permissions(PERMISSIONS.VENDOR.ENQUIRIES_MANAGE)
  @ApiOperation({ summary: 'Get one enquiry with my quotation' })
  get(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.getForVendor(requireVendorEntityId(user), id);
  }

  @Put(':id/quotation')
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @Permissions(PERMISSIONS.VENDOR.ENQUIRIES_MANAGE)
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: QUOTATION_FILE_MAX_BYTES },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'Send or replace my quotation (optional image or PDF in `file`)',
  })
  sendQuotation(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SendQuotationDto,
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    const vendorId = requireVendorEntityId(user);
    return this.service.sendQuotation(vendorId, user.userId, id, dto, file);
  }
}

@ApiTags('Admin - Vendor Enquiries')
@Controller('admin/vendor-enquiries')
@Roles(PlatformRole.ADMIN)
@RequireActiveContext(PermissionScope.ADMIN)
@ApiBearerAuth()
export class AdminVendorEnquiriesController {
  constructor(private readonly service: VendorEnquiriesService) {}

  @Get()
  @HttpCode(200)
  @Permissions(PERMISSIONS.ADMIN.VENDOR_ENQUIRIES_VIEW)
  @ApiOperation({ summary: 'List all enquiries to vendors' })
  list(@Query() filters: AdminVendorEnquiryFiltersDto) {
    return this.service.listForAdmin(filters);
  }

  @Get('vendor-summary')
  @HttpCode(200)
  @Permissions(PERMISSIONS.ADMIN.VENDOR_ENQUIRIES_VIEW)
  @ApiOperation({ summary: 'Enquiries received, quoted and won per vendor' })
  getVendorSummary(@Query() filters: VendorSummaryFiltersDto) {
    return this.service.getVendorSummary(filters);
  }

  @Get(':id')
  @HttpCode(200)
  @Permissions(PERMISSIONS.ADMIN.VENDOR_ENQUIRIES_VIEW)
  @ApiOperation({ summary: 'Get one enquiry with all quotations' })
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.getForAdmin(id);
  }

  @Patch(':id/remove')
  @HttpCode(200)
  @Permissions(PERMISSIONS.ADMIN.VENDOR_ENQUIRIES_MANAGE)
  @ApiOperation({ summary: 'Remove a spam or abusive enquiry' })
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RemoveVendorEnquiryDto,
  ) {
    return this.service.remove(user, id, dto);
  }
}
