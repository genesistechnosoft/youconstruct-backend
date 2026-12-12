import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  MediaEntityType,
  ProductStatus,
} from '../../../generated/prisma/client.js';
import { formatMoney } from '../../common/utils/money.util';
import { MediaService } from '../media/media.service';
import { AddWishlistItemDto } from './dto/add-wishlist-item.dto';
import { WishlistItemRecord, WishlistRepository } from './wishlist.repository';

@Injectable()
export class WishlistService {
  constructor(
    private readonly wishlistRepository: WishlistRepository,
    private readonly mediaService: MediaService,
  ) {}

  async getWishlist(userId: string) {
    const items = await this.wishlistRepository.findAllByUser(userId);
    const data = await this.toViews(items);

    return { message: 'Wishlist fetched successfully', data };
  }

  async addItem(userId: string, dto: AddWishlistItemDto) {
    const product = await this.wishlistRepository.findActiveProduct(
      dto.productId,
    );
    if (!product) {
      throw new BadRequestException(
        'Product is not available or vendor is not approved',
      );
    }

    if (dto.variantId) {
      const variant = await this.wishlistRepository.findActiveVariant(
        dto.variantId,
        dto.productId,
      );
      if (!variant) {
        throw new BadRequestException(
          'Variant not found or does not belong to this product',
        );
      }
    }

    const existing = await this.wishlistRepository.findByUserAndProduct(
      userId,
      dto.productId,
      dto.variantId ?? null,
    );
    if (existing) {
      const [view] = await this.toViews([existing]);
      return { message: 'Item already in wishlist', data: view };
    }

    const item = await this.wishlistRepository.create({
      userId,
      productId: dto.productId,
      variantId: dto.variantId ?? null,
    });

    const [view] = await this.toViews([item]);
    return { message: 'Item added to wishlist', data: view };
  }

  async removeItem(userId: string, id: string) {
    const item = await this.wishlistRepository.findById(id);
    if (!item) {
      throw new NotFoundException('Wishlist item not found');
    }
    if (item.userId !== userId) {
      throw new ForbiddenException('You do not own this wishlist item');
    }

    await this.wishlistRepository.delete(id);
    return { message: 'Item removed from wishlist', data: null };
  }

  private async toViews(items: WishlistItemRecord[]) {
    const [productImages, variantImages] = await Promise.all([
      this.mediaService.getPrimaryImagesForEntities(MediaEntityType.PRODUCT, [
        ...new Set(items.map((item) => item.productId)),
      ]),
      this.mediaService.getPrimaryImagesForEntities(
        MediaEntityType.PRODUCT_VARIANT,
        items.flatMap((item) => (item.variantId ? [item.variantId] : [])),
      ),
    ]);

    return items.map((item) => {
      const { product, variant } = item;
      const {
        variants: [cheapest],
        vendor,
      } = product;
      const isProductAvailable =
        product.status === ProductStatus.ACTIVE &&
        !product.deletedAt &&
        vendor.isApproved &&
        !vendor.deletedAt;
      const productImage = productImages.get(product.id) ?? null;

      return {
        id: item.id,
        createdAt: item.createdAt,
        product: {
          id: product.id,
          name: product.name,
          slug: product.slug,
          status: product.status,
          shortDescription: product.shortDescription,
          category: product.category,
          brand: product.brand,
          vendor: {
            id: vendor.id,
            businessName: vendor.businessName,
            slug: vendor.slug,
          },
          variantCount: product._count.variants,
          displayPrice: cheapest ? formatMoney(cheapest.sellingPrice) : null,
          unit: cheapest?.primaryUnit ?? null,
          stockQuantity: this.toStockQuantity(cheapest?.inventory),
          isAvailable: isProductAvailable && Boolean(cheapest),
          primaryImage: productImage,
        },
        variant: variant
          ? {
              id: variant.id,
              name: variant.name ?? product.name,
              sku: variant.sku,
              price: formatMoney(variant.price),
              sellingPrice: formatMoney(variant.sellingPrice),
              unit: variant.primaryUnit,
              stockQuantity: this.toStockQuantity(variant.inventory),
              isAvailable:
                isProductAvailable && variant.isActive && !variant.deletedAt,
              primaryImage: variantImages.get(variant.id) ?? productImage,
            }
          : null,
      };
    });
  }

  private toStockQuantity(
    inventory?: { quantity: number; allowBackorder: boolean } | null,
  ) {
    const quantity = inventory?.quantity ?? 0;
    return quantity <= 0 && !inventory?.allowBackorder ? 0 : quantity;
  }
}
