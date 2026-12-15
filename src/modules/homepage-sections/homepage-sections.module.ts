import { forwardRef, Module } from '@nestjs/common';
import { CouponsModule } from '../coupons/coupons.module';
import { ProductsModule } from '../products/products.module';
import { ProfessionalDiscoveryModule } from '../professional-discovery/professional-discovery.module';
import { VendorDashboardModule } from '../vendor-dashboard/vendor-dashboard.module';
import { HomepageSectionsController } from './homepage-sections.controller';
import { HomepageSectionsRepository } from './homepage-sections.repository';
import { HomepageSectionsService } from './homepage-sections.service';

@Module({
  imports: [
    CouponsModule,
    forwardRef(() => ProductsModule),
    ProfessionalDiscoveryModule,
    VendorDashboardModule,
  ],
  controllers: [HomepageSectionsController],
  providers: [HomepageSectionsService, HomepageSectionsRepository],
  exports: [HomepageSectionsService],
})
export class HomepageSectionsModule {}
