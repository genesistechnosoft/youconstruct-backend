import { Injectable } from '@nestjs/common';
import { BannersService } from '../banners/banners.service';
import { BrandsService } from '../brands/brands.service';
import { CategoriesService } from '../categories/categories.service';
import { CouponsService } from '../coupons/coupons.service';
import { HomepageSectionsService } from '../homepage-sections/homepage-sections.service';
import { ProductsService } from '../products/products.service';
import { ReelsFeedService } from '../reels/reels-feed.service';
import { VendorDashboardService } from '../vendor-dashboard/vendor-dashboard.service';

@Injectable()
export class HomeService {
  constructor(
    private readonly bannersService: BannersService,
    private readonly brandsService: BrandsService,
    private readonly categoriesService: CategoriesService,
    private readonly couponsService: CouponsService,
    private readonly homepageSectionsService: HomepageSectionsService,
    private readonly productsService: ProductsService,
    private readonly vendorDashboardService: VendorDashboardService,
    private readonly reelsFeedService: ReelsFeedService,
  ) {}

  async getHome() {
    const [
      banners,
      brands,
      categories,
      coupons,
      newArrivals,
      vendors,
      reels,
      sections,
    ] = await Promise.all([
      this.bannersService.findPublic(),
      this.brandsService.listHighlights(12),
      this.categoriesService.listPublicParents(),
      this.couponsService.listPublicPlatform(10),
      this.productsService.getNewArrivalsStrip(10, 3),
      this.vendorDashboardService.listPublic({ page: 1, limit: 10 }),
      this.reelsFeedService.getHomeStrip(10),
      this.homepageSectionsService.getPublicSections(),
    ]);

    return {
      message: 'Homepage fetched successfully',
      data: {
        banners: banners.data,
        brands,
        categories,
        coupons,
        newArrivals,
        vendors: vendors.data,
        reels,
        ...sections,
      },
    };
  }
}
