export const MAX_VENDORS_PER_ENQUIRY = 10;
export const MAX_IMAGES_PER_ENQUIRY = 5;
/** Per customer, in any 24 hours. */
export const DAILY_ENQUIRY_LIMIT = 10;

/** Upload caps enforced while the request is read; MediaService re-checks by type. */
export const ENQUIRY_IMAGE_MAX_BYTES = 10 * 1024 * 1024;
export const QUOTATION_FILE_MAX_BYTES = 20 * 1024 * 1024;

/** Where an enquiry stands for one vendor. Derived, not stored. */
export enum VendorInboxStatus {
  NEW = 'NEW',
  QUOTED = 'QUOTED',
  SELECTED = 'SELECTED',
  NOT_SELECTED = 'NOT_SELECTED',
  CLOSED = 'CLOSED',
}
