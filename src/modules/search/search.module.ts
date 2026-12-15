import { Module } from '@nestjs/common';
import { RedisCacheService } from '../../common/redis/redis-cache.service';
import { BrandsModule } from '../brands/brands.module';
import { CategoriesModule } from '../categories/categories.module';
import { MediaModule } from '../media/media.module';
import { ProductsModule } from '../products/products.module';
import { ProfessionalDiscoveryModule } from '../professional-discovery/professional-discovery.module';
import { VendorDashboardModule } from '../vendor-dashboard/vendor-dashboard.module';
import { SearchController } from './search.controller';
import { SearchRepository } from './search.repository';
import { SearchService } from './search.service';

/**
 * Public global search (GET /api/v1/search). Matching and ranking run in
 * Postgres (full-text + pg_trgm); search vectors are kept fresh by DB
 * triggers from the 20261214100000_search_foundation migration, so feature
 * modules need no indexing hooks. Grouped mode returns compact suggestions
 * (own selects); single-type mode returns full cards from the owning services.
 */
@Module({
  imports: [
    ProductsModule,
    CategoriesModule,
    BrandsModule,
    MediaModule,
    ProfessionalDiscoveryModule,
    VendorDashboardModule,
  ],
  controllers: [SearchController],
  providers: [SearchService, SearchRepository, RedisCacheService],
})
export class SearchModule {}
