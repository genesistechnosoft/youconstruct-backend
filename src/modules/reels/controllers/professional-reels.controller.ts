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
import { requireProfessionalEntityId } from '../../../common/utils/active-context.util';
import { PERMISSIONS } from '../../rbac/permissions.constants';
import { CreateProfessionalReelDto } from '../dto/create-reel.dto';
import { ReelFiltersDto } from '../dto/reel-filters.dto';
import { UpdateProfessionalReelDto } from '../dto/update-reel.dto';
import { ReelsAuthorService } from '../reels-author.service';
import type { ReelAuthor } from '../reels.repository';

@ApiTags('Professional - Reels')
@Controller('professional/reels')
@Roles(PlatformRole.PROFESSIONAL)
@RequireActiveContext(PermissionScope.PROFESSIONAL)
@ApiBearerAuth()
export class ProfessionalReelsController {
  constructor(private readonly service: ReelsAuthorService) {}

  @Get()
  @HttpCode(200)
  @Permissions(PERMISSIONS.PROFESSIONAL.REELS_VIEW)
  @ApiOperation({ summary: 'List my profile reels with status and counts' })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() filters: ReelFiltersDto,
  ) {
    return this.service.listMyReels(this.author(user), filters);
  }

  @Get(':id')
  @HttpCode(200)
  @Permissions(PERMISSIONS.PROFESSIONAL.REELS_VIEW)
  @ApiOperation({ summary: 'Get one of my profile reels' })
  get(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.getMyReel(this.author(user), id);
  }

  @Post()
  @HttpCode(201)
  @Permissions(PERMISSIONS.PROFESSIONAL.REELS_MANAGE)
  @ApiOperation({
    summary: 'Start a reel upload (mobile app)',
    description:
      'Creates the reel in UPLOADING and returns presigned PUT URLs for the compressed video and the poster. Upload both, then call POST /professional/reels/:id/complete.',
  })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateProfessionalReelDto,
  ) {
    return this.service.createReel(this.author(user), user.userId, dto);
  }

  @Post(':id/complete')
  @HttpCode(200)
  @Permissions(PERMISSIONS.PROFESSIONAL.REELS_MANAGE)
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
  @Permissions(PERMISSIONS.PROFESSIONAL.REELS_MANAGE)
  @ApiOperation({
    summary: 'Edit caption / linked project',
    description: 'Published reels are updated live without another review.',
  })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProfessionalReelDto,
  ) {
    return this.service.updateReel(this.author(user), user.userId, id, dto);
  }

  @Delete(':id')
  @HttpCode(200)
  @Permissions(PERMISSIONS.PROFESSIONAL.REELS_MANAGE)
  @ApiOperation({ summary: 'Delete one of my profile reels' })
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.deleteReel(this.author(user), user.userId, id);
  }

  private author(user: AuthenticatedUser): ReelAuthor {
    return {
      type: ReelAuthorType.PROFESSIONAL,
      profileId: requireProfessionalEntityId(user),
    };
  }
}
