import { Injectable } from '@nestjs/common';
import { BannersService } from '../banners/banners.service';
import { BrandsService } from '../brands/brands.service';
import { CategoriesService } from '../categories/categories.service';
import { HomepageSectionsService } from '../homepage-sections/homepage-sections.service';
import { ReelsFeedService } from '../reels/reels-feed.service';

@Injectable()
export class HomeService {
  constructor(
    private readonly bannersService: BannersService,
    private readonly brandsService: BrandsService,
    private readonly categoriesService: CategoriesService,
    private readonly homepageSectionsService: HomepageSectionsService,
    private readonly reelsFeedService: ReelsFeedService,
  ) {}

  async getHome() {
    const [banners, brands, categories, reels, sections] = await Promise.all([
      this.bannersService.findPublic(),
      this.brandsService.listHighlights(12),
      this.categoriesService.listPublicParents(),
      this.reelsFeedService.getHomeStrip(10),
      this.homepageSectionsService.getPublicSections(),
    ]);

    return {
      message: 'Homepage fetched successfully',
      data: {
        banners: banners.data,
        brands,
        categories,
        reels,
        ...sections,
      },
    };
  }
}
