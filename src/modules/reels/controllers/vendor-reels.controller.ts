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
import {
  PermissionScope,
  ReelAuthorType,
} from '../../../../generated/prisma/client.js';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { RequireActiveContext } from '../../../common/decorators/require-active-context.decorator';
import {
  PlatformRole,
  Roles,
} from '../../../common/decorators/roles.decorator';
import type { AuthenticatedUser } from '../../../common/types/auth-user.type';
import { requireVendorEntityId } from '../../../common/utils/active-context.util';
import { PERMISSIONS } from '../../rbac/permissions.constants';
import { CreateVendorReelDto } from '../dto/create-reel.dto';
import { ReelFiltersDto } from '../dto/reel-filters.dto';
import { UpdateVendorReelDto } from '../dto/update-reel.dto';
import { ReelsAuthorService } from '../reels-author.service';
import type { ReelAuthor } from '../reels.repository';

@ApiTags('Vendor - Reels')
@Controller('vendor/reels')
@Roles(PlatformRole.VENDOR)
@RequireActiveContext(PermissionScope.VENDOR)
@ApiBearerAuth()
export class VendorReelsController {
  constructor(private readonly service: ReelsAuthorService) {}

  @Get()
  @HttpCode(200)
  @Permissions(PERMISSIONS.VENDOR.REELS_VIEW)
  @ApiOperation({ summary: 'List my store reels with status and counts' })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() filters: ReelFiltersDto,
  ) {
    return this.service.listMyReels(this.author(user), filters);
  }

  @Get(':id')
  @HttpCode(200)
  @Permissions(PERMISSIONS.VENDOR.REELS_VIEW)
  @ApiOperation({ summary: 'Get one of my store reels' })
  get(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.getMyReel(this.author(user), id);
  }

  @Post()
  @HttpCode(201)
  @Permissions(PERMISSIONS.VENDOR.REELS_MANAGE)
  @ApiOperation({
    summary: 'Start a reel upload (mobile app)',
    description:
      'Creates the reel in UPLOADING and returns presigned PUT URLs for the compressed video and the poster. Upload both, then call POST /vendor/reels/:id/complete.',
  })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateVendorReelDto,
  ) {
    return this.service.createReel(this.author(user), user.userId, dto);
  }

  @Post(':id/complete')
  @HttpCode(200)
  @Permissions(PERMISSIONS.VENDOR.REELS_MANAGE)
  @ApiOperation({
    summary: 'Finish a reel upload',
    description:
      'Checks the uploaded files and submits the reel for review (or publishes it when auto-approve is on).',
  })
  complete(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.completeUpload(this.author(user), user.userId, id);
  }

  @Patch(':id')
  @HttpCode(200)
  @Permissions(PERMISSIONS.VENDOR.REELS_MANAGE)
  @ApiOperation({
    summary: 'Edit caption / product tags',
    description: 'Published reels are updated live without another review.',
  })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateVendorReelDto,
  ) {
    return this.service.updateReel(this.author(user), user.userId, id, dto);
  }

  @Delete(':id')
  @HttpCode(200)
  @Permissions(PERMISSIONS.VENDOR.REELS_MANAGE)
  @ApiOperation({ summary: 'Delete one of my store reels' })
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.deleteReel(this.author(user), user.userId, id);
  }

  private author(user: AuthenticatedUser): ReelAuthor {
    return {
      type: ReelAuthorType.VENDOR,
      profileId: requireVendorEntityId(user),
    };
  }
}
