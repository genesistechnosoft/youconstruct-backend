import { applyDecorators, SetMetadata } from '@nestjs/common';
import { Public } from './public.decorator';

export const IS_OPTIONAL_AUTH_KEY = 'isOptionalAuth';

/**
 * Public route that still identifies the caller when a valid Bearer token is
 * sent (so responses can include per-user fields such as isLikedByMe). A
 * missing, invalid or expired token is treated as logged out, never a 401.
 */
export const OptionalAuth = () =>
  applyDecorators(Public(), SetMetadata(IS_OPTIONAL_AUTH_KEY, true));
