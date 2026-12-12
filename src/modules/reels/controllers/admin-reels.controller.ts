import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PermissionScope } from '../../../../generated/prisma/client.js';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { RequireActiveContext } from '../../../common/decorators/require-active-context.decorator';
import {
  PlatformRole,
  Roles,
} from '../../../common/decorators/roles.decorator';
import type { AuthenticatedUser } from '../../../common/types/auth-user.type';
import { PERMISSIONS } from '../../rbac/permissions.constants';
import { AdminReelFiltersDto } from '../dto/admin-reel-filters.dto';
import {
  RejectReelDto,
  RemoveReelDto,
  SetReelLegalHoldDto,
} from '../dto/moderate-reel.dto';
import { ReelsModerationService } from '../reels-moderation.service';

@ApiTags('Admin - Reels')
@Controller('admin/reels')
@Roles(PlatformRole.ADMIN)
@RequireActiveContext(PermissionScope.ADMIN)
@ApiBearerAuth()
export class AdminReelsController {
  constructor(private readonly service: ReelsModerationService) {}

  @Get()
  @HttpCode(200)
  @Permissions(PERMISSIONS.ADMIN.REELS_MODERATE)
  @ApiOperation({
    summary: 'List reels (review queue, search, filters)',
    description:
      'Excludes UPLOADING unless status is given. status=PENDING_REVIEW is ordered oldest first.',
  })
  list(@Query() filters: AdminReelFiltersDto) {
    return this.service.listReels(filters);
  }

  @Get(':id')
  @HttpCode(200)
  @Permissions(PERMISSIONS.ADMIN.REELS_MODERATE)
  @ApiOperation({
    summary: 'Get a reel with author, legal hold and moderation history',
  })
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.getReel(id);
  }

  @Patch(':id/approve')
  @HttpCode(200)
  @Permissions(PERMISSIONS.ADMIN.REELS_MODERATE)
  @ApiOperation({ summary: 'Approve a pending reel (publishes it)' })
  approve(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.approveReel(id, user.userId);
  }

  @Patch(':id/reject')
  @HttpCode(200)
  @Permissions(PERMISSIONS.ADMIN.REELS_MODERATE)
  @ApiOperation({ summary: 'Reject a pending reel' })
  reject(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectReelDto,
  ) {
    return this.service.rejectReel(id, user.userId, dto);
  }

  @Patch(':id/remove')
  @HttpCode(200)
  @Permissions(PERMISSIONS.ADMIN.REELS_MODERATE)
  @ApiOperation({
    summary: 'Remove a published reel (hidden now, files kept for retention)',
  })
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RemoveReelDto,
  ) {
    return this.service.removeReel(id, user.userId, dto);
  }

  @Patch(':id/legal-hold')
  @HttpCode(200)
  @Permissions(PERMISSIONS.ADMIN.REELS_MODERATE)
  @ApiOperation({
    summary: 'Set or release legal hold (stops the retention purge)',
  })
  setLegalHold(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetReelLegalHoldDto,
  ) {
    return this.service.setLegalHold(id, user.userId, dto);
  }
}
