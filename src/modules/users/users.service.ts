import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { LocationsService } from '../locations/locations.service';
import { MediaService } from '../media/media.service';
import { CreateAddressDto } from './dto/create-address.dto';
import { UpdateAddressDto } from './dto/update-address.dto';
import { UsersRepository } from './users.repository';

@Injectable()
export class UsersService {
  constructor(
    private readonly usersRepository: UsersRepository,
    private readonly mediaService: MediaService,
    private readonly locationsService: LocationsService,
  ) {}

  async getMe(userId: string) {
    const user = await this.usersRepository.findById(userId);
    if (!user) {
      throw new NotFoundException('User not found');
    }
    return {
      message: 'Profile fetched successfully',
      data: await this.withProfileExtras(user),
    };
  }

  async updateMe(userId: string, dto: { name?: string; fcmToken?: string }) {
    const user = await this.usersRepository.findById(userId);
    if (!user) {
      throw new NotFoundException('User not found');
    }

    const updatedUser = await this.usersRepository.update(userId, {
      ...(dto.name !== undefined && { name: dto.name }),
      ...(dto.fcmToken !== undefined && { fcmToken: dto.fcmToken }),
    });

    return {
      message: 'Profile updated successfully',
      data: await this.withProfileExtras(updatedUser),
    };
  }

  /** Upload or replace the signed-in customer's profile photo. */
  async uploadProfilePhoto(
    userId: string,
    file: Express.Multer.File | undefined,
  ) {
    const user = await this.usersRepository.findById(userId);
    if (!user) {
      throw new NotFoundException('User not found');
    }

    await this.mediaService.uploadUserProfilePhoto(userId, file);
    return {
      message: 'Profile photo uploaded successfully',
      data: { avatarUrl: await this.mediaService.getUserAvatarUrl(userId) },
    };
  }

  async removeProfilePhoto(userId: string) {
    const user = await this.usersRepository.findById(userId);
    if (!user) {
      throw new NotFoundException('User not found');
    }

    await this.mediaService.removeUserProfilePhoto(userId);
    return {
      message: 'Profile photo removed successfully',
      data: { avatarUrl: null },
    };
  }

  /** hasPassword and avatarUrl are derived; neither is a users column. */
  private async withProfileExtras<T extends { id: string }>(user: T) {
    const [hasPassword, avatarUrl] = await Promise.all([
      this.usersRepository.hasPassword(user.id),
      this.mediaService.getUserAvatarUrl(user.id),
    ]);
    return { ...user, avatarUrl, hasPassword };
  }

  async getAddresses(userId: string) {
    const addresses = await this.usersRepository.findAddresses(userId);
    return { message: 'Addresses fetched successfully', data: addresses };
  }

  async addAddress(userId: string, dto: CreateAddressDto) {
    const { cityId, pincode, latitude, longitude, ...details } = dto;
    const position = await this.locationsService.resolveLocation(
      { cityId, pincode, latitude, longitude },
      null,
    );
    if (position.latitude == null || position.longitude == null) {
      throw new BadRequestException('Address position could not be determined');
    }

    const address = await this.usersRepository.createAddress(userId, {
      ...details,
      cityId,
      pincode,
      latitude: position.latitude,
      longitude: position.longitude,
    });
    return { message: 'Address added successfully', data: address };
  }

  async updateAddress(
    userId: string,
    addressId: string,
    dto: UpdateAddressDto,
  ) {
    const address = await this.usersRepository.findAddressById(
      addressId,
      userId,
    );
    if (!address) {
      throw new NotFoundException('Address not found');
    }

    const { cityId, pincode, latitude, longitude, ...details } = dto;
    const location = await this.locationsService.resolveLocation(
      { cityId, pincode, latitude, longitude },
      {
        cityId: address.city.id,
        pincode: address.pincode,
        latitude: address.latitude,
        longitude: address.longitude,
      },
    );

    const updatedAddress = await this.usersRepository.updateAddress(
      addressId,
      userId,
      {
        ...details,
        // Never null here: the stored address already has every field.
        cityId: location.cityId ?? undefined,
        pincode: location.pincode ?? undefined,
        latitude: location.latitude ?? undefined,
        longitude: location.longitude ?? undefined,
      },
    );
    return { message: 'Address updated successfully', data: updatedAddress };
  }

  async deleteAddress(userId: string, addressId: string) {
    const address = await this.usersRepository.findAddressById(
      addressId,
      userId,
    );
    if (!address) {
      throw new NotFoundException('Address not found');
    }

    await this.usersRepository.softDeleteAddress(addressId);
    return { message: 'Address deleted successfully', data: null };
  }
}
