import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { OptionalAuth } from '../../../common/decorators/optional-auth.decorator';
import { Public } from '../../../common/decorators/public.decorator';
import type { AuthenticatedUser } from '../../../common/types/auth-user.type';
import {
  ReelCursorQueryDto,
  ReelFeedQueryDto,
} from '../dto/reel-feed-query.dto';
import { ReelsFeedService } from '../reels-feed.service';

const VIEWER_ACTION_THROTTLE = { default: { limit: 60, ttl: 60000 } };

@ApiTags('Reels')
@Controller('reels')
export class PublicReelsController {
  constructor(private readonly service: ReelsFeedService) {}

  // Static paths first so they are not read as :id.

  @Get('liked')
  @HttpCode(200)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'My liked reels (any logged-in user)' })
  liked(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ReelCursorQueryDto,
  ) {
    return this.service.listLiked(user.userId, query);
  }

  @Get('saved')
  @HttpCode(200)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'My saved reels (any logged-in user)' })
  saved(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ReelCursorQueryDto,
  ) {
    return this.service.listSaved(user.userId, query);
  }

  @Get('by-code/:code')
  @OptionalAuth()
  @HttpCode(200)
  @ApiOperation({ summary: 'Open a share link (/r/:code)' })
  byCode(
    @Param('code') code: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.service.getReelByCode(code, user?.userId);
  }

  @Get()
  @OptionalAuth()
  @HttpCode(200)
  @ApiOperation({
    summary: 'Reels feed (all / vendor only / professional only)',
  })
  feed(
    @Query() query: ReelFeedQueryDto,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.service.listFeed(query, user?.userId);
  }

  @Get(':id')
  @OptionalAuth()
  @HttpCode(200)
  @ApiOperation({ summary: 'Get one published reel' })
  get(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    return this.service.getReel(id, user?.userId);
  }

  @Post(':id/views')
  @Public()
  @Throttle(VIEWER_ACTION_THROTTLE)
  @HttpCode(200)
  @ApiOperation({ summary: 'Count a view (call when a reel is opened)' })
  view(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.recordView(id);
  }

  @Post(':id/share')
  @Public()
  @Throttle(VIEWER_ACTION_THROTTLE)
  @HttpCode(200)
  @ApiOperation({ summary: 'Count a share (call when share is tapped)' })
  share(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.recordShare(id);
  }

  @Post(':id/like')
  @Throttle(VIEWER_ACTION_THROTTLE)
  @HttpCode(200)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Like a reel (idempotent)' })
  like(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.setLike(id, user.userId, true);
  }

  @Delete(':id/like')
  @Throttle(VIEWER_ACTION_THROTTLE)
  @HttpCode(200)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Unlike a reel (idempotent)' })
  unlike(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.setLike(id, user.userId, false);
  }

  @Post(':id/save')
  @Throttle(VIEWER_ACTION_THROTTLE)
  @HttpCode(200)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Save a reel for later (idempotent)' })
  save(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.setSave(id, user.userId, true);
  }

  @Delete(':id/save')
  @Throttle(VIEWER_ACTION_THROTTLE)
  @HttpCode(200)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Remove a reel from saved (idempotent)' })
  unsave(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.setSave(id, user.userId, false);
  }
}
