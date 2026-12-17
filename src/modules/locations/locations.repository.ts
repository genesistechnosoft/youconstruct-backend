import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service';

const STATE_SELECT = { id: true, code: true, name: true } as const;

const ADMIN_CITY_SELECT = {
  id: true,
  name: true,
  slug: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
  state: { select: STATE_SELECT },
  _count: { select: { pincodes: true } },
} as const;

const PINCODE_SELECT = {
  pincode: true,
  district: true,
  latitude: true,
  longitude: true,
  isApproximate: true,
  city: {
    select: {
      id: true,
      name: true,
      slug: true,
      isActive: true,
      state: { select: STATE_SELECT },
    },
  },
} as const;

@Injectable()
export class LocationsRepository {
  constructor(private readonly prisma: PrismaService) {}

  findStates() {
    return this.prisma.state.findMany({
      orderBy: { name: 'asc' },
      select: STATE_SELECT,
    });
  }

  findStateById(id: string) {
    return this.prisma.state.findUnique({
      where: { id },
      select: STATE_SELECT,
    });
  }

  findActiveCities(stateId: string) {
    return this.prisma.city.findMany({
      where: { stateId, isActive: true },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, slug: true },
    });
  }

  async findCitiesAdmin(filters: {
    stateId?: string;
    search?: string;
    isActive?: boolean;
    skip: number;
    take: number;
  }) {
    const where: Prisma.CityWhereInput = {
      ...(filters.stateId && { stateId: filters.stateId }),
      ...(filters.isActive !== undefined && { isActive: filters.isActive }),
      ...(filters.search && {
        name: { contains: filters.search, mode: 'insensitive' },
      }),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.city.findMany({
        where,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip: filters.skip,
        take: filters.take,
        select: ADMIN_CITY_SELECT,
      }),
      this.prisma.city.count({ where }),
    ]);
    return { items, total };
  }

  findCityById(id: string) {
    return this.prisma.city.findUnique({
      where: { id },
      select: ADMIN_CITY_SELECT,
    });
  }

  async createCity(data: { stateId: string; name: string; slug: string }) {
    try {
      return await this.prisma.city.create({ data, select: ADMIN_CITY_SELECT });
    } catch (error) {
      this.handleCityError(error);
    }
  }

  async updateCity(
    id: string,
    data: { name?: string; slug?: string; isActive?: boolean },
  ) {
    try {
      return await this.prisma.city.update({
        where: { id },
        data,
        select: ADMIN_CITY_SELECT,
      });
    } catch (error) {
      this.handleCityError(error);
    }
  }

  findPincode(pincode: string) {
    return this.prisma.pincode.findUnique({
      where: { pincode },
      select: PINCODE_SELECT,
    });
  }

  savePincode(
    pincode: string,
    data: {
      cityId: string;
      latitude: number;
      longitude: number;
      isApproximate: boolean;
    },
  ) {
    return this.prisma.pincode.upsert({
      where: { pincode },
      create: { pincode, ...data, isManual: true },
      update: { ...data, isManual: true },
      select: PINCODE_SELECT,
    });
  }

  private handleCityError(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2002') {
        throw new ConflictException('City already exists in this state');
      }
      if (error.code === 'P2025') {
        throw new NotFoundException('City not found');
      }
    }
    throw error;
  }
}
