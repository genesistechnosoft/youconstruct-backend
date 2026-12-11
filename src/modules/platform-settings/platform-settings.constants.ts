import {
  PlatformSettingValueType,
  Prisma,
} from '../../../generated/prisma/client.js';

export type PlatformSettingDefinition = {
  namespace: string;
  key: string;
  valueType: PlatformSettingValueType;
  label: string;
  description: string;
  defaultValue: Prisma.InputJsonValue;
  isEditable: boolean;
  isPublic: boolean;
  /** Inclusive lower bound for NUMBER settings. */
  min?: number;
  /** Inclusive upper bound for NUMBER settings. */
  max?: number;
};

export const PLATFORM_SETTING_DEFINITIONS = [
  {
    namespace: 'finance',
    key: 'minPayoutAmount',
    valueType: PlatformSettingValueType.DECIMAL_STRING,
    label: 'Minimum payout amount',
    description: 'Minimum vendor payout request amount in INR.',
    defaultValue: '100.00',
    isEditable: true,
    isPublic: false,
  },
  {
    namespace: 'finance',
    key: 'payoutsEnabled',
    valueType: PlatformSettingValueType.BOOLEAN,
    label: 'Payouts enabled',
    description: 'Controls whether vendors can request payouts.',
    defaultValue: true,
    isEditable: true,
    isPublic: false,
  },
  {
    namespace: 'finance',
    key: 'defaultCommissionRate',
    valueType: PlatformSettingValueType.DECIMAL_STRING,
    label: 'Default commission rate',
    description:
      'Default platform commission rate for vendors without an override.',
    defaultValue: '0.1000',
    isEditable: true,
    isPublic: false,
  },
  {
    namespace: 'commerce',
    key: 'onlinePaymentTimeoutMinutes',
    valueType: PlatformSettingValueType.NUMBER,
    label: 'Online payment timeout minutes',
    description:
      'Minutes before unpaid online orders are cancelled and restocked.',
    defaultValue: 30,
    isEditable: true,
    isPublic: false,
  },
  {
    namespace: 'commerce',
    key: 'platformFreightEnabled',
    valueType: PlatformSettingValueType.BOOLEAN,
    label: 'Platform freight enabled',
    description:
      'When enabled, checkout uses a flat platform freight per vendor and skips vendor shipping methods.',
    defaultValue: true,
    isEditable: true,
    isPublic: false,
  },
  {
    namespace: 'commerce',
    key: 'platformFreightAmount',
    valueType: PlatformSettingValueType.DECIMAL_STRING,
    label: 'Platform freight amount',
    description:
      'Flat freight charged once per vendor when platform freight is enabled.',
    defaultValue: '500.00',
    isEditable: true,
    isPublic: false,
  },
  {
    namespace: 'commerce',
    key: 'codAdvanceRate',
    valueType: PlatformSettingValueType.DECIMAL_STRING,
    label: 'COD advance rate',
    description:
      'Share of merchandise (after discount) collected online for COD orders.',
    defaultValue: '0.5000',
    isEditable: true,
    isPublic: false,
  },
  {
    namespace: 'commerce',
    key: 'customerCancelWindowHours',
    valueType: PlatformSettingValueType.NUMBER,
    label: 'Customer cancel window hours',
    description:
      'Hours after order creation during which a customer may cancel, unless already dispatched.',
    defaultValue: 24,
    isEditable: true,
    isPublic: false,
  },
  {
    namespace: 'commerce',
    key: 'returnWindowHours',
    valueType: PlatformSettingValueType.NUMBER,
    label: 'Return window hours',
    description:
      'Hours after OTP-confirmed delivery during which a quantity may be returned.',
    defaultValue: 48,
    isEditable: true,
    isPublic: false,
  },
  {
    namespace: 'commerce',
    key: 'deliveryOtpTtlMinutes',
    valueType: PlatformSettingValueType.NUMBER,
    label: 'Delivery OTP expiry minutes',
    description: 'Minutes before a delivery or return OTP expires.',
    defaultValue: 10,
    isEditable: true,
    isPublic: false,
  },
  {
    namespace: 'commerce',
    key: 'deliveryOtpMaxAttempts',
    valueType: PlatformSettingValueType.NUMBER,
    label: 'Delivery OTP max attempts',
    description: 'Maximum verification attempts for a delivery or return OTP.',
    defaultValue: 5,
    isEditable: true,
    isPublic: false,
  },
  {
    namespace: 'commerce',
    key: 'codEnabled',
    valueType: PlatformSettingValueType.BOOLEAN,
    label: 'COD enabled',
    description:
      'Controls whether customers can place cash-on-delivery orders.',
    defaultValue: true,
    isEditable: true,
    isPublic: false,
  },
  {
    namespace: 'commerce',
    key: 'returnsEnabled',
    valueType: PlatformSettingValueType.BOOLEAN,
    label: 'Returns enabled',
    description: 'Controls customer return/RMA features.',
    defaultValue: true,
    isEditable: true,
    isPublic: false,
  },
  {
    namespace: 'notifications',
    key: 'fcmEnabled',
    valueType: PlatformSettingValueType.BOOLEAN,
    label: 'FCM notifications enabled',
    description: 'Controls push notification delivery.',
    defaultValue: true,
    isEditable: true,
    isPublic: false,
  },
  {
    namespace: 'notifications',
    key: 'smsEnabled',
    valueType: PlatformSettingValueType.BOOLEAN,
    label: 'SMS notifications enabled',
    description: 'Controls SMS notification delivery.',
    defaultValue: true,
    isEditable: true,
    isPublic: false,
  },
  {
    namespace: 'notifications',
    key: 'emailEnabled',
    valueType: PlatformSettingValueType.BOOLEAN,
    label: 'Email notifications enabled',
    description: 'Controls email notification delivery.',
    defaultValue: true,
    isEditable: true,
    isPublic: false,
  },
  {
    namespace: 'notifications',
    key: 'eventToggles',
    valueType: PlatformSettingValueType.JSON,
    label: 'Notification event toggles',
    description: 'Per-event notification enable flags.',
    defaultValue: {
      order: true,
      product: true,
      kyc: true,
      payout: true,
      coupon: true,
      bulkUpload: true,
      returns: true,
      professional: true,
    },
    isEditable: true,
    isPublic: false,
  },
  {
    namespace: 'security',
    key: 'cartMutationLimitPerMinute',
    valueType: PlatformSettingValueType.NUMBER,
    label: 'Cart mutation limit per minute',
    description: 'Per-IP rate limit for cart mutation endpoints.',
    defaultValue: 30,
    isEditable: true,
    isPublic: false,
  },
  {
    namespace: 'security',
    key: 'checkoutLimitPerMinute',
    valueType: PlatformSettingValueType.NUMBER,
    label: 'Checkout limit per minute',
    description: 'Per-IP rate limit for checkout endpoint.',
    defaultValue: 10,
    isEditable: true,
    isPublic: false,
  },
  {
    namespace: 'security',
    key: 'paymentVerifyLimitPerMinute',
    valueType: PlatformSettingValueType.NUMBER,
    label: 'Payment verify limit per minute',
    description: 'Per-IP rate limit for payment verification endpoint.',
    defaultValue: 10,
    isEditable: true,
    isPublic: false,
  },
  {
    namespace: 'security',
    key: 'productBrowseLimitPerMinute',
    valueType: PlatformSettingValueType.NUMBER,
    label: 'Product browse limit per minute',
    description: 'Per-IP rate limit for public product browsing.',
    defaultValue: 60,
    isEditable: true,
    isPublic: false,
  },
  {
    namespace: 'vendor',
    key: 'requiredKycDocuments',
    valueType: PlatformSettingValueType.STRING_ARRAY,
    label: 'Required KYC documents',
    description: 'KYC documents that must be verified before vendor approval.',
    defaultValue: ['AADHAAR', 'PAN', 'GST'],
    isEditable: true,
    isPublic: false,
  },
  {
    namespace: 'vendor',
    key: 'autoApproveAfterRequiredDocsVerified',
    valueType: PlatformSettingValueType.BOOLEAN,
    label: 'Auto-approve vendor after KYC verification',
    description:
      'Automatically approves vendor once all required KYC docs are verified.',
    defaultValue: true,
    isEditable: true,
    isPublic: false,
  },
  {
    namespace: 'coupons',
    key: 'platformCouponsEnabled',
    valueType: PlatformSettingValueType.BOOLEAN,
    label: 'Platform coupons enabled',
    description: 'Controls admin-created full-cart coupons.',
    defaultValue: true,
    isEditable: true,
    isPublic: false,
  },
  {
    namespace: 'coupons',
    key: 'vendorCouponsEnabled',
    valueType: PlatformSettingValueType.BOOLEAN,
    label: 'Vendor coupons enabled',
    description: 'Controls vendor-created coupons scoped to vendor products.',
    defaultValue: true,
    isEditable: true,
    isPublic: false,
  },
  {
    namespace: 'coupons',
    key: 'allowStacking',
    valueType: PlatformSettingValueType.BOOLEAN,
    label: 'Coupon stacking enabled',
    description: 'Controls whether multiple coupons can be applied together.',
    defaultValue: false,
    isEditable: true,
    isPublic: false,
  },

  {
    namespace: 'catalog',
    key: 'newArrivalDays',
    valueType: PlatformSettingValueType.NUMBER,
    label: 'New arrival window (days)',
    description:
      'A product counts as a new arrival for this many days after it first goes live.',
    defaultValue: 30,
    isEditable: true,
    isPublic: false,
    min: 1,
    max: 365,
  },

  // ── PROFESSIONAL ─────────────────────────────────────
  {
    namespace: 'professional',
    key: 'autoApproveProfiles',
    valueType: PlatformSettingValueType.BOOLEAN,
    label: 'Auto-approve professional profiles',
    description:
      'When enabled, professional profiles are automatically approved on submit without admin review.',
    defaultValue: false,
    isEditable: true,
    isPublic: false,
  },
  {
    namespace: 'professional',
    key: 'autoApproveProjects',
    valueType: PlatformSettingValueType.BOOLEAN,
    label: 'Auto-approve professional projects',
    description:
      'When enabled, submitted projects are automatically approved without admin review.',
    defaultValue: false,
    isEditable: true,
    isPublic: false,
  },
  {
    namespace: 'professional',
    key: 'maxCategoriesPerProfile',
    valueType: PlatformSettingValueType.NUMBER,
    label: 'Max categories per professional profile',
    description:
      'Maximum number of categories a professional profile can be linked to.',
    defaultValue: 5,
    isEditable: true,
    isPublic: false,
    min: 1,
    max: 20,
  },
  {
    namespace: 'professional',
    key: 'maxProjectsPerProfessional',
    valueType: PlatformSettingValueType.NUMBER,
    label: 'Max projects per professional',
    description:
      'Maximum number of non-deleted projects a professional can have.',
    defaultValue: 100,
    isEditable: true,
    isPublic: false,
    min: 1,
    max: 500,
  },
  {
    namespace: 'professional',
    key: 'maxPhotosPerProject',
    valueType: PlatformSettingValueType.NUMBER,
    label: 'Max photos per project',
    description:
      'Maximum number of photos that can be attached to a single project.',
    defaultValue: 20,
    isEditable: true,
    isPublic: false,
    min: 1,
    max: 100,
  },
  {
    namespace: 'professional',
    key: 'removalPurgeDelayDays',
    valueType: PlatformSettingValueType.NUMBER,
    label: 'Removal purge delay (days)',
    description:
      'Days to wait after a project is REMOVED before purging its media from storage. ' +
      'Project is hidden from public immediately on removal regardless of this delay. ' +
      'Set to 0 to purge immediately. If the delayed job is lost (e.g. Redis restart), ' +
      'media will not be purged until the admin re-removes or a manual cleanup runs.',
    defaultValue: 30,
    isEditable: true,
    isPublic: false,
    min: 0,
    max: 365,
  },
] satisfies PlatformSettingDefinition[];

export function findPlatformSettingDefinition(namespace: string, key: string) {
  return PLATFORM_SETTING_DEFINITIONS.find(
    (definition) =>
      definition.namespace === namespace && definition.key === key,
  );
}
