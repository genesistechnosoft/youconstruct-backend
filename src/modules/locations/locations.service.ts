import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DOMAIN_ERROR_CODES } from '../../common/errors/domain-error-code';
import { domainBadRequest } from '../../common/errors/domain-exception';
import { paginate, paginationMeta } from '../../common/utils/pagination.util';
import { generateSlug } from '../../common/utils/slug.util';
import { AdminCityFiltersDto } from './dto/admin-city-filters.dto';
import { CreateCityDto } from './dto/create-city.dto';
import { SavePincodeDto } from './dto/save-pincode.dto';
import { UpdateCityDto } from './dto/update-city.dto';
import { LocationFieldsDto } from './dto/location-fields.dto';
import { LocationsRepository } from './locations.repository';

type AdminCityRow = NonNullable<
  Awaited<ReturnType<LocationsRepository['findCityById']>>
>;
type PincodeRow = NonNullable<
  Awaited<ReturnType<LocationsRepository['findPincode']>>
>;

/** Location columns as stored on an address, vendor or professional. */
export type StoredLocation = {
  cityId: string | null;
  pincode: string | null;
  latitude: number | null;
  longitude: number | null;
};

export type GeoPoint = { latitude: number; longitude: number };

@Injectable()
export class LocationsService {
  constructor(private readonly locationsRepository: LocationsRepository) {}

  async findStates() {
    return {
      message: 'States fetched successfully',
      data: await this.locationsRepository.findStates(),
    };
  }

  async findCities(stateId: string) {
    await this.assertStateExists(stateId);
    return {
      message: 'Cities fetched successfully',
      data: await this.locationsRepository.findActiveCities(stateId),
    };
  }

  async findPincode(pincode: string) {
    const row = await this.locationsRepository.findPincode(pincode);
    if (!row) {
      throw new NotFoundException('Pincode not found');
    }
    return {
      message: 'Pincode fetched successfully',
      data: this.toPincode(row),
    };
  }

  async findCitiesAdmin(filters: AdminCityFiltersDto) {
    const { page = 1, limit = 20, stateId, search, isActive } = filters;
    const { items, total } = await this.locationsRepository.findCitiesAdmin({
      stateId,
      search,
      isActive,
      ...paginate(page, limit),
    });
    return {
      message: 'Cities fetched successfully',
      data: items.map((city) => this.toAdminCity(city)),
      meta: paginationMeta(page, limit, total),
    };
  }

  async createCity(dto: CreateCityDto) {
    await this.assertStateExists(dto.stateId);
    const city = await this.locationsRepository.createCity({
      stateId: dto.stateId,
      name: dto.name,
      slug: this.toSlug(dto.name),
    });
    return {
      message: 'City created successfully',
      data: this.toAdminCity(city),
    };
  }

  async updateCity(id: string, dto: UpdateCityDto) {
    const city = await this.locationsRepository.updateCity(id, {
      ...(dto.name !== undefined && {
        name: dto.name,
        slug: this.toSlug(dto.name),
      }),
      ...(dto.isActive !== undefined && { isActive: dto.isActive }),
    });
    return {
      message: 'City updated successfully',
      data: this.toAdminCity(city),
    };
  }

  async savePincode(pincode: string, dto: SavePincodeDto) {
    if ((dto.latitude === undefined) !== (dto.longitude === undefined)) {
      throw new BadRequestException(
        'latitude and longitude must be sent together',
      );
    }
    const [city, existing] = await Promise.all([
      this.locationsRepository.findCityById(dto.cityId),
      this.locationsRepository.findPincode(pincode),
    ]);
    if (!city) {
      throw new NotFoundException('City not found');
    }

    const hasNewPoint = dto.latitude !== undefined;
    const latitude = dto.latitude ?? existing?.latitude;
    const longitude = dto.longitude ?? existing?.longitude;
    if (latitude === undefined || longitude === undefined) {
      throw new BadRequestException(
        'latitude and longitude are required for a new pincode',
      );
    }

    const saved = await this.locationsRepository.savePincode(pincode, {
      cityId: dto.cityId,
      latitude,
      longitude,
      isApproximate: hasNewPoint ? false : (existing?.isApproximate ?? false),
    });
    return {
      message: 'Pincode saved successfully',
      data: this.toPincode(saved),
    };
  }

  /**
   * The point for a visitor's location: coordinates if sent, otherwise the
   * pincode's centre. Null when nothing was sent or the pincode is unknown.
   */
  async findPosition(input: {
    pincode?: string;
    latitude?: number;
    longitude?: number;
  }): Promise<GeoPoint | null> {
    const { pincode, latitude, longitude } = input;
    if ((latitude === undefined) !== (longitude === undefined)) {
      throw new BadRequestException(
        'latitude and longitude must be sent together',
      );
    }
    if (latitude !== undefined && longitude !== undefined) {
      return { latitude, longitude };
    }
    const row = pincode
      ? await this.locationsRepository.findPincode(pincode)
      : null;
    return row && { latitude: row.latitude, longitude: row.longitude };
  }

  /**
   * Validates location input against the master data and returns the columns to
   * write (empty when no location field was sent). The city must be in the
   * pincode's state. When the pincode changes without coordinates, the position
   * becomes the pincode's centre, or null when the caller needs an exact pin.
   */
  async resolveLocation(
    input: LocationFieldsDto,
    current: StoredLocation | null,
    options: { requireExactPin?: boolean } = {},
  ): Promise<Partial<StoredLocation>> {
    const hasLatitude = input.latitude != null;
    if (hasLatitude !== (input.longitude != null)) {
      throw new BadRequestException(
        'latitude and longitude must be sent together',
      );
    }
    if (!input.cityId && !input.pincode && !hasLatitude) {
      return {};
    }

    const cityId = input.cityId ?? current?.cityId ?? null;
    const pincode = input.pincode ?? current?.pincode ?? null;
    const [city, pincodeRow] = await Promise.all([
      cityId ? this.locationsRepository.findCityById(cityId) : null,
      pincode ? this.locationsRepository.findPincode(pincode) : null,
    ]);

    // A city disabled after it was saved stays valid on that record.
    if (cityId && (!city || (!city.isActive && cityId !== current?.cityId))) {
      throw domainBadRequest(
        DOMAIN_ERROR_CODES.CITY_NOT_AVAILABLE,
        'City not found. Choose one from the list.',
      );
    }
    if (pincode && !pincodeRow) {
      throw domainBadRequest(
        DOMAIN_ERROR_CODES.PINCODE_NOT_FOUND,
        `Pincode ${pincode} was not found`,
      );
    }
    if (city && pincodeRow && city.state.id !== pincodeRow.city.state.id) {
      throw domainBadRequest(
        DOMAIN_ERROR_CODES.CITY_PINCODE_MISMATCH,
        `Pincode ${pincodeRow.pincode} is in ${pincodeRow.city.state.name}, but the selected city is in ${city.state.name}`,
      );
    }

    return {
      cityId,
      pincode,
      ...this.resolvePosition(input, current, pincodeRow, options),
    };
  }

  private resolvePosition(
    input: LocationFieldsDto,
    current: StoredLocation | null,
    pincodeRow: PincodeRow | null,
    { requireExactPin = false }: { requireExactPin?: boolean },
  ): Pick<StoredLocation, 'latitude' | 'longitude'> {
    if (input.latitude != null && input.longitude != null) {
      return { latitude: input.latitude, longitude: input.longitude };
    }

    const pincodeChanged =
      pincodeRow !== null && pincodeRow.pincode !== current?.pincode;
    if (current?.latitude != null && !pincodeChanged) {
      return { latitude: current.latitude, longitude: current.longitude };
    }
    if (requireExactPin || !pincodeRow) {
      return { latitude: null, longitude: null };
    }
    return { latitude: pincodeRow.latitude, longitude: pincodeRow.longitude };
  }

  private async assertStateExists(stateId: string) {
    const state = await this.locationsRepository.findStateById(stateId);
    if (!state) {
      throw new NotFoundException('State not found');
    }
  }

  private toSlug(name: string) {
    const slug = generateSlug(name);
    if (!slug) {
      throw new BadRequestException('name must contain letters or numbers');
    }
    return slug;
  }

  /** A disabled city is hidden (city: null); state and position still work. */
  private toPincode({ city, ...pincode }: PincodeRow) {
    const { isActive, state, ...publicCity } = city;
    return { ...pincode, city: isActive ? publicCity : null, state };
  }

  private toAdminCity({ _count, ...city }: AdminCityRow) {
    return { ...city, pincodeCount: _count.pincodes };
  }
}
