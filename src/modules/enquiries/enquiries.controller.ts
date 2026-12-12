import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PermissionScope } from '../../../generated/prisma/client.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { RequireActiveContext } from '../../common/decorators/require-active-context.decorator';
import { PlatformRole, Roles } from '../../common/decorators/roles.decorator';
import type { AuthenticatedUser } from '../../common/types/auth-user.type';
import { requireProfessionalEntityId } from '../../common/utils/active-context.util';
import { PERMISSIONS } from '../rbac/permissions.constants';
import { CreateEnquiryDto } from './dto/create-enquiry.dto';
import {
  AdminEnquiryFiltersDto,
  CustomerEnquiryFiltersDto,
  EnquiryFiltersDto,
} from './dto/enquiry-filters.dto';
import { UpdateEnquiryStatusDto } from './dto/update-enquiry-status.dto';
import { EnquiriesService } from './enquiries.service';

@ApiTags('Customer - Enquiries')
@Controller('customer/enquiries')
@Roles(PlatformRole.CUSTOMER)
@ApiBearerAuth()
export class CustomerEnquiriesController {
  constructor(private readonly service: EnquiriesService) {}

  @Post()
  @HttpCode(201)
  @ApiOperation({ summary: 'Send an enquiry to a professional' })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateEnquiryDto,
  ) {
    return this.service.create(user.userId, dto);
  }

  @Get()
  @HttpCode(200)
  @ApiOperation({ summary: 'List the enquiries I have sent' })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() filters: CustomerEnquiryFiltersDto,
  ) {
    return this.service.listForCustomer(user.userId, filters);
  }
}

@ApiTags('Professional - Enquiries')
@Controller('professional/enquiries')
@Roles(PlatformRole.PROFESSIONAL)
@RequireActiveContext(PermissionScope.PROFESSIONAL)
@ApiBearerAuth()
export class ProfessionalEnquiriesController {
  constructor(private readonly service: EnquiriesService) {}

  @Get()
  @HttpCode(200)
  @Permissions(PERMISSIONS.PROFESSIONAL.ENQUIRIES_MANAGE)
  @ApiOperation({ summary: 'List enquiries received' })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() filters: EnquiryFiltersDto,
  ) {
    const profileId = requireProfessionalEntityId(user);
    return this.service.listForProfessional(profileId, filters);
  }

  @Get(':id')
  @HttpCode(200)
  @Permissions(PERMISSIONS.PROFESSIONAL.ENQUIRIES_MANAGE)
  @ApiOperation({ summary: 'Get one enquiry' })
  get(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const profileId = requireProfessionalEntityId(user);
    return this.service.getForProfessional(profileId, id);
  }

  @Patch(':id/status')
  @HttpCode(200)
  @Permissions(PERMISSIONS.PROFESSIONAL.ENQUIRIES_MANAGE)
  @ApiOperation({ summary: 'Mark an enquiry contacted or closed' })
  updateStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateEnquiryStatusDto,
  ) {
    const profileId = requireProfessionalEntityId(user);
    return this.service.updateStatus(profileId, id, dto);
  }
}

@ApiTags('Admin - Professional Enquiries')
@Controller('admin/professional-enquiries')
@Roles(PlatformRole.ADMIN)
@RequireActiveContext(PermissionScope.ADMIN)
@ApiBearerAuth()
export class AdminEnquiriesController {
  constructor(private readonly service: EnquiriesService) {}

  @Get()
  @HttpCode(200)
  @Permissions(PERMISSIONS.ADMIN_PROFESSIONAL.PROFESSIONAL_ENQUIRIES_VIEW)
  @ApiOperation({ summary: 'List enquiries across professionals' })
  list(@Query() filters: AdminEnquiryFiltersDto) {
    return this.service.listForAdmin(filters);
  }
}
