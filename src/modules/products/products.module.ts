import { forwardRef, Module } from '@nestjs/common';
import { CategoriesModule } from '../categories/categories.module';
import { HomepageSectionsModule } from '../homepage-sections/homepage-sections.module';
import { LocationsModule } from '../locations/locations.module';
import { MediaModule } from '../media/media.module';
import { VendorStoreModule } from '../vendor-store/vendor-store.module';
import {
  AdminProductsController,
  ProductsController,
  VendorProductsController,
  VendorSkusController,
} from './products.controller';
import { ProductsRepository } from './products.repository';
import { ProductsService } from './products.service';

@Module({
  imports: [
    LocationsModule,
    MediaModule,
    VendorStoreModule,
    CategoriesModule,
    // GET /products/featured reads the curated list.
    forwardRef(() => HomepageSectionsModule),
  ],
  controllers: [
    ProductsController,
    VendorProductsController,
    VendorSkusController,
    AdminProductsController,
  ],
  providers: [ProductsService, ProductsRepository],
  exports: [ProductsService],
})
export class ProductsModule {}
