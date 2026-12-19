import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { PermissionScope } from '../../../generated/prisma/client.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { RequireActiveContext } from '../../common/decorators/require-active-context.decorator';
import { PlatformRole, Roles } from '../../common/decorators/roles.decorator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import type { AuthenticatedUser } from '../../common/types/auth-user.type';
import { requireVendorEntityId } from '../../common/utils/active-context.util';
import { PERMISSIONS } from '../rbac/permissions.constants';
import { CreateReviewDto, UpdateReviewDto } from './dto/review.dto';
import {
  AdminReviewFiltersDto,
  VendorReviewFiltersDto,
} from './dto/review-filters.dto';
import { ReviewsService } from './reviews.service';

@ApiTags('Public - Reviews')
@Public()
@Controller('products/:productId/reviews')
export class PublicReviewsController {
  constructor(private readonly service: ReviewsService) {}

  @Get()
  @HttpCode(200)
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @ApiOperation({ summary: 'Reviews and rating summary of a product' })
  list(
    @Param('productId', ParseUUIDPipe) productId: string,
    @Query() query: PaginationQueryDto,
  ) {
    return this.service.listPublic(productId, query);
  }
}

@ApiTags('Customer - Reviews')
@Controller('customer/products/:productId/review')
@Roles(PlatformRole.CUSTOMER)
@ApiBearerAuth()
export class CustomerReviewsController {
  constructor(private readonly service: ReviewsService) {}

  @Get()
  @HttpCode(200)
  @ApiOperation({ summary: 'My review, and whether I can write one' })
  get(
    @CurrentUser() user: AuthenticatedUser,
    @Param('productId', ParseUUIDPipe) productId: string,
  ) {
    return this.service.getOwn(user.userId, productId);
  }

  @Post()
  @HttpCode(201)
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @ApiOperation({ summary: 'Review a delivered product' })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Body() dto: CreateReviewDto,
  ) {
    return this.service.create(user.userId, productId, dto);
  }

  @Patch()
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @ApiOperation({ summary: 'Edit my review' })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Body() dto: UpdateReviewDto,
  ) {
    return this.service.update(user.userId, productId, dto);
  }

  @Delete()
  @HttpCode(200)
  @ApiOperation({ summary: 'Delete my review' })
  delete(
    @CurrentUser() user: AuthenticatedUser,
    @Param('productId', ParseUUIDPipe) productId: string,
  ) {
    return this.service.deleteOwn(user.userId, productId);
  }
}

@ApiTags('Vendor - Reviews')
@Controller('vendor/reviews')
@Roles(PlatformRole.VENDOR)
@RequireActiveContext(PermissionScope.VENDOR)
@ApiBearerAuth()
export class VendorReviewsController {
  constructor(private readonly service: ReviewsService) {}

  @Get()
  @HttpCode(200)
  @Permissions(PERMISSIONS.VENDOR.PRODUCTS_VIEW)
  @ApiOperation({ summary: "Reviews of the store's products (read only)" })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() filters: VendorReviewFiltersDto,
  ) {
    return this.service.listForVendor(requireVendorEntityId(user), filters);
  }
}

@ApiTags('Admin - Reviews')
@Controller('admin/reviews')
@Roles(PlatformRole.ADMIN)
@RequireActiveContext(PermissionScope.ADMIN)
@ApiBearerAuth()
export class AdminReviewsController {
  constructor(private readonly service: ReviewsService) {}

  @Get()
  @HttpCode(200)
  @Permissions(PERMISSIONS.ADMIN.REVIEWS_MODERATE)
  @ApiOperation({ summary: 'List all product reviews' })
  list(@Query() filters: AdminReviewFiltersDto) {
    return this.service.listForAdmin(filters);
  }

  @Delete(':id')
  @HttpCode(200)
  @Permissions(PERMISSIONS.ADMIN.REVIEWS_MODERATE)
  @ApiOperation({ summary: 'Remove an abusive review (final)' })
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.remove(user, id);
  }
}
