import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PermissionScope } from '../../../generated/prisma/client.js';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { RequireActiveContext } from '../../common/decorators/require-active-context.decorator';
import { PlatformRole, Roles } from '../../common/decorators/roles.decorator';
import { PERMISSIONS } from '../rbac/permissions.constants';
import { AdminCityFiltersDto } from './dto/admin-city-filters.dto';
import { CreateCityDto } from './dto/create-city.dto';
import { PincodeParamDto } from './dto/pincode-param.dto';
import { SavePincodeDto } from './dto/save-pincode.dto';
import { UpdateCityDto } from './dto/update-city.dto';
import { LocationsService } from './locations.service';

@ApiTags('Locations')
@Public()
@Controller('locations')
export class LocationsController {
  constructor(private readonly locationsService: LocationsService) {}

  @Get('states')
  @HttpCode(200)
  @ApiOperation({ summary: 'List all states and union territories' })
  findStates() {
    return this.locationsService.findStates();
  }

  @Get('states/:stateId/cities')
  @HttpCode(200)
  @ApiOperation({ summary: 'List active cities of a state' })
  findCities(@Param('stateId', ParseUUIDPipe) stateId: string) {
    return this.locationsService.findCities(stateId);
  }

  @Get('pincodes/:pincode')
  @HttpCode(200)
  @ApiOperation({ summary: 'Get city, state and coordinates of a pincode' })
  findPincode(@Param() params: PincodeParamDto) {
    return this.locationsService.findPincode(params.pincode);
  }
}

@ApiTags('Admin - Locations')
@Controller('admin/locations')
@Roles(PlatformRole.ADMIN)
@RequireActiveContext(PermissionScope.ADMIN)
@Permissions(PERMISSIONS.ADMIN.LOCATIONS_MANAGE)
@ApiBearerAuth()
export class AdminLocationsController {
  constructor(private readonly locationsService: LocationsService) {}

  @Get('cities')
  @HttpCode(200)
  @ApiOperation({ summary: 'List cities including inactive' })
  findCities(@Query() filters: AdminCityFiltersDto) {
    return this.locationsService.findCitiesAdmin(filters);
  }

  @Post('cities')
  @HttpCode(200)
  @ApiOperation({ summary: 'Add a city' })
  createCity(@Body() dto: CreateCityDto) {
    return this.locationsService.createCity(dto);
  }

  @Patch('cities/:id')
  @HttpCode(200)
  @ApiOperation({ summary: 'Rename, enable or disable a city' })
  updateCity(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCityDto,
  ) {
    return this.locationsService.updateCity(id, dto);
  }

  @Put('pincodes/:pincode')
  @HttpCode(200)
  @ApiOperation({ summary: 'Add a pincode, or correct its city or position' })
  savePincode(@Param() params: PincodeParamDto, @Body() dto: SavePincodeDto) {
    return this.locationsService.savePincode(params.pincode, dto);
  }
}
