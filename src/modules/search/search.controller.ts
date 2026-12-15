import { Controller, Get, HttpCode, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../../common/decorators/public.decorator';
import { SearchQueryDto } from './dto/search-query.dto';
import { SearchService } from './search.service';

@ApiTags('Search')
@Public()
@Controller('search')
export class SearchController {
  constructor(private readonly searchService: SearchService) {}

  @Get()
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Global search: grouped across products, categories, brands, professionals and vendors, or one paginated type',
  })
  search(@Query() query: SearchQueryDto) {
    return this.searchService.search(query);
  }
}
