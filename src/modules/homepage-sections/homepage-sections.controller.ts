import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseEnumPipe,
  Put,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import {
  HomepageSection,
  PermissionScope,
} from '../../../generated/prisma/client.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { RequireActiveContext } from '../../common/decorators/require-active-context.decorator';
import { PlatformRole, Roles } from '../../common/decorators/roles.decorator';
import type { AuthenticatedUser } from '../../common/types/auth-user.type';
import { PERMISSIONS } from '../rbac/permissions.constants';
import { CouponCandidatesQueryDto } from './dto/coupon-candidates-query.dto';
import { SaveHomepageSectionDto } from './dto/save-homepage-section.dto';
import { HomepageSectionsService } from './homepage-sections.service';

@ApiTags('Admin - Homepage sections')
@Controller('admin/homepage-sections')
@Roles(PlatformRole.ADMIN)
@RequireActiveContext(PermissionScope.ADMIN)
@Permissions(PERMISSIONS.ADMIN.CATALOG_MANAGE)
@ApiBearerAuth()
export class HomepageSectionsController {
  constructor(
    private readonly homepageSectionsService: HomepageSectionsService,
  ) {}

  @Get()
  @HttpCode(200)
  @ApiOperation({ summary: 'List all homepage sections with their picks' })
  findAll() {
    return this.homepageSectionsService.findAll();
  }

  @Get('coupon-candidates')
  @HttpCode(200)
  @ApiOperation({
    summary: 'List platform and vendor coupons that can be featured',
  })
  listCouponCandidates(@Query() query: CouponCandidatesQueryDto) {
    return this.homepageSectionsService.listCouponCandidates(query);
  }

  @Get(':section')
  @HttpCode(200)
  @ApiParam({ name: 'section', enum: HomepageSection })
  @ApiOperation({ summary: 'Get one homepage section with its picks' })
  findOne(
    @Param('section', new ParseEnumPipe(HomepageSection))
    section: HomepageSection,
  ) {
    return this.homepageSectionsService.findOne(section);
  }

  @Put(':section')
  @HttpCode(200)
  @ApiParam({ name: 'section', enum: HomepageSection })
  @ApiOperation({
    summary: 'Replace the picks of a homepage section, in display order',
  })
  save(
    @Param('section', new ParseEnumPipe(HomepageSection))
    section: HomepageSection,
    @Body() dto: SaveHomepageSectionDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.homepageSectionsService.save(section, dto, user.userId);
  }
}
