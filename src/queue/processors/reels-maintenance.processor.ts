import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { ReelsMaintenanceService } from '../../modules/reels/reels-maintenance.service';
import { REELS_MAINTENANCE_QUEUE } from '../queue.constants';

/** Runs the scheduled reel housekeeping jobs (see ReelsMaintenanceService). */
@Processor(REELS_MAINTENANCE_QUEUE)
export class ReelsMaintenanceProcessor extends WorkerHost {
  constructor(private readonly maintenance: ReelsMaintenanceService) {
    super();
  }

  process(job: Job) {
    return this.maintenance.run(job.name);
  }
}
