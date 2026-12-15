import { Module } from '@nestjs/common';
import { BannersModule } from '../banners/banners.module';
import { BrandsModule } from '../brands/brands.module';
import { CategoriesModule } from '../categories/categories.module';
import { HomepageSectionsModule } from '../homepage-sections/homepage-sections.module';
import { ReelsModule } from '../reels/reels.module';
import { HomeController } from './home.controller';
import { HomeService } from './home.service';

@Module({
  imports: [
    BannersModule,
    BrandsModule,
    CategoriesModule,
    HomepageSectionsModule,
    ReelsModule,
  ],
  controllers: [HomeController],
  providers: [HomeService],
})
export class HomeModule {}
