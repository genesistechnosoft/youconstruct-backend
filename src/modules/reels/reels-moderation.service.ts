import { Injectable, NotFoundException } from '@nestjs/common';
import {
  NotificationEventType,
  ReelModerationAction,
  ReelStatus,
} from '../../../generated/prisma/client.js';
import { domainBadRequest } from '../../common/errors/domain-exception';
import { DOMAIN_ERROR_CODES } from '../../common/errors/domain-error-code';
import { paginationMeta } from '../../common/utils/pagination.util';
import { NotificationEmitterService } from '../notifications/notification-emitter.service';
import { SecurityAuditService } from '../rbac/security-audit.service';
import { AdminReelFiltersDto } from './dto/admin-reel-filters.dto';
import {
  RejectReelDto,
  RemoveReelDto,
  SetReelLegalHoldDto,
} from './dto/moderate-reel.dto';
import { ReelLifecycleService } from './reel-lifecycle.service';
import { ReelViewsService } from './reel-views.service';
import { ReelAdminRecord, ReelsRepository } from './reels.repository';

/** Admin review queue and moderation actions. */
@Injectable()
export class ReelsModerationService {
  constructor(
    private readonly repo: ReelsRepository,
    private readonly views: ReelViewsService,
    private readonly lifecycle: ReelLifecycleService,
    private readonly notifications: NotificationEmitterService,
    private readonly securityAudit: SecurityAuditService,
  ) {}

  async listReels(filters: AdminReelFiltersDto) {
    const { items, total } = await this.repo.findForAdmin(filters);
    const files = await this.views.loadFiles(items.map((item) => item.id));
    return {
      message: 'Reels fetched successfully',
      data: await Promise.all(
        items.map((item) => this.views.toAdminView(item, files.get(item.id))),
      ),
      meta: paginationMeta(filters.page, filters.limit, total),
    };
  }

  async getReel(reelId: string) {
    const reel = await this.requireReel(reelId);
    const [files, events] = await Promise.all([
      this.views.loadFiles([reel.id]),
      this.repo.findModerationEvents(reel.id),
    ]);
    return {
      message: 'Reel fetched successfully',
      data: {
        ...(await this.views.toAdminView(reel, files.get(reel.id))),
        history: this.views.toHistoryView(events),
      },
    };
  }

  async approveReel(reelId: string, actorUserId: string) {
    const reel = await this.requireReel(reelId);
    this.requireStatus(reel, ReelStatus.PENDING_REVIEW, 'approved');

    const files = (await this.views.loadFiles([reel.id])).get(reel.id);
    if (!files?.video || !files.poster) {
      throw new NotFoundException('Reel files not found');
    }
    const isPublished = await this.lifecycle.publish({
      reelId: reel.id,
      media: [files.video, files.poster],
      actorUserId,
      action: ReelModerationAction.APPROVED,
    });
    if (!isPublished) {
      throw this.changedMeanwhile();
    }

    this.audit(actorUserId, 'REEL_APPROVE', reel.id);
    this.notifyAuthor(reel, {
      eventType: NotificationEventType.REEL_APPROVED,
      title: 'Reel approved',
      body: 'Your reel is now live.',
    });
    return this.respond('Reel approved', reel.id);
  }

  async rejectReel(reelId: string, actorUserId: string, dto: RejectReelDto) {
    const reel = await this.requireReel(reelId);
    this.requireStatus(reel, ReelStatus.PENDING_REVIEW, 'rejected');

    const isRejected = await this.repo.reject({
      reelId: reel.id,
      actorUserId,
      reason: dto.rejectionReason,
      purgeAfter: await this.lifecycle.retentionPurgeAfter(),
    });
    if (!isRejected) {
      throw this.changedMeanwhile();
    }

    this.audit(actorUserId, 'REEL_REJECT', reel.id, {
      reason: dto.rejectionReason,
    });
    this.notifyAuthor(reel, {
      eventType: NotificationEventType.REEL_REJECTED,
      title: 'Reel rejected',
      body: dto.rejectionReason,
    });
    return this.respond('Reel rejected', reel.id);
  }

  /** Takes a published reel down: hidden at once, files kept privately for the retention period. */
  async removeReel(reelId: string, actorUserId: string, dto: RemoveReelDto) {
    const reel = await this.requireReel(reelId);
    this.requireStatus(reel, ReelStatus.PUBLISHED, 'removed');

    const isRemoved = await this.repo.removeByAdmin({
      reelId: reel.id,
      actorUserId,
      reason: dto.removalReason,
      purgeAfter: await this.lifecycle.retentionPurgeAfter(),
    });
    if (!isRemoved) {
      throw this.changedMeanwhile();
    }

    const files = (await this.views.loadFiles([reel.id])).get(reel.id);
    await this.lifecycle.takeDownFiles(
      reel.id,
      [files?.video, files?.poster].filter((media) => media !== undefined),
    );

    this.audit(actorUserId, 'REEL_REMOVE', reel.id, {
      reason: dto.removalReason,
    });
    this.notifyAuthor(reel, {
      eventType: NotificationEventType.REEL_REMOVED,
      title: 'Reel removed',
      body: dto.removalReason,
    });
    return this.respond('Reel removed', reel.id);
  }

  async setLegalHold(
    reelId: string,
    actorUserId: string,
    dto: SetReelLegalHoldDto,
  ) {
    const reel = await this.requireReel(reelId);
    if (reel.isOnLegalHold === dto.isOnLegalHold) {
      return this.respond(
        dto.isOnLegalHold
          ? 'Reel is already on legal hold'
          : 'Reel is not on legal hold',
        reel.id,
      );
    }
    if (dto.isOnLegalHold && reel.purgedAt) {
      throw domainBadRequest(
        DOMAIN_ERROR_CODES.INVALID_STATUS_TRANSITION,
        'Reel files were already purged; there is nothing left to hold',
      );
    }

    const isChanged = await this.repo.setLegalHold({
      reelId: reel.id,
      actorUserId,
      isOnLegalHold: dto.isOnLegalHold,
      reason: dto.reason ?? null,
    });
    if (!isChanged) {
      throw this.changedMeanwhile();
    }

    this.audit(
      actorUserId,
      dto.isOnLegalHold ? 'REEL_LEGAL_HOLD_ON' : 'REEL_LEGAL_HOLD_OFF',
      reel.id,
      dto.reason ? { reason: dto.reason } : undefined,
    );
    return this.respond(
      dto.isOnLegalHold ? 'Legal hold set' : 'Legal hold released',
      reel.id,
    );
  }

  // ── Helpers ────────────────────────────────────────────────────────────────

  private async requireReel(reelId: string) {
    const reel = await this.repo.findByIdForAdmin(reelId);
    if (!reel) {
      throw new NotFoundException('Reel not found');
    }
    return reel;
  }

  private requireStatus(
    reel: ReelAdminRecord,
    expected: ReelStatus,
    verb: string,
  ) {
    if (reel.status !== expected) {
      throw domainBadRequest(
        DOMAIN_ERROR_CODES.INVALID_STATUS_TRANSITION,
        `Only ${expected} reels can be ${verb} (this reel is ${reel.status})`,
      );
    }
  }

  private changedMeanwhile() {
    return domainBadRequest(
      DOMAIN_ERROR_CODES.INVALID_STATUS_TRANSITION,
      'Reel changed while processing; refresh and try again',
    );
  }

  private async respond(message: string, reelId: string) {
    const { data } = await this.getReel(reelId);
    return { message, data };
  }

  private audit(
    actorUserId: string,
    action: string,
    reelId: string,
    metadata?: Record<string, string>,
  ) {
    this.securityAudit.log({
      actorUserId,
      action,
      result: 'SUCCESS',
      targetType: 'reel',
      targetId: reelId,
      ...(metadata && { metadata }),
    });
  }

  /** Notifies the profile owner and, if different, the team member who uploaded the reel. */
  private notifyAuthor(
    reel: ReelAdminRecord,
    message: {
      eventType: NotificationEventType;
      title: string;
      body: string;
    },
  ) {
    const ownerUserId =
      reel.vendorProfile?.userId ?? reel.professionalProfile?.userId;
    const recipients = new Set(
      [ownerUserId, reel.createdBy.id].filter(
        (userId): userId is string => typeof userId === 'string',
      ),
    );
    for (const userId of recipients) {
      this.notifications.emit({
        userId,
        ...message,
        data: { reelId: reel.id, shortCode: reel.shortCode },
      });
    }
  }
}
