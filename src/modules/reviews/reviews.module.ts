import { Module } from '@nestjs/common';
import { MediaModule } from '../media/media.module';
import { ProductsModule } from '../products/products.module';
import {
  AdminReviewsController,
  CustomerReviewsController,
  PublicReviewsController,
  VendorReviewsController,
} from './reviews.controller';
import { ReviewsRepository } from './reviews.repository';
import { ReviewsService } from './reviews.service';

/** Product ratings and reviews. Professionals and vendors are not reviewed. */
@Module({
  imports: [MediaModule, ProductsModule],
  controllers: [
    PublicReviewsController,
    CustomerReviewsController,
    VendorReviewsController,
    AdminReviewsController,
  ],
  providers: [ReviewsService, ReviewsRepository],
  exports: [ReviewsService],
})
export class ReviewsModule {}
