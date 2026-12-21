export type SponsorPackageId = 'listing' | 'banner' | 'banner_popup';

export type SponsorCategory =
  | 'Coaching'
  | 'Food'
  | 'Books'
  | 'Mobile'
  | 'Online Shop'
  | 'Others';

export type SponsorPaymentMethod = 'bKash' | 'Nagad';
export type SponsorPaymentStatus = 'paid' | 'partial' | 'due';
export type SponsorApplicationStatus = 'pending' | 'approved' | 'rejected';
export type SponsorCouponStatus = 'active' | 'used' | 'expired';

export interface SponsorPackageConfig {
  id: SponsorPackageId;
  nameEn: string;
  nameBn: string;
  subtitleBn: string;
  foundingPrice: number;
  regularPrice: number;
  durationDays: number;
  includesBanner: boolean;
  includesPopup: boolean;
  featuresBn: string[];
  placement: 'partner_grid' | 'deals_hero' | 'entrance_popup';
}

export interface SponsorshipConfigDoc {
  foundingLimit: number;
  foundingUsedCount: number;
  packages: Record<SponsorPackageId, SponsorPackageConfig>;
  bkashNumber: string;
  nagadNumber: string;
  whatsappNumber: string;
  studentReachLabel: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface SponsorshipApplicationDoc {
  id: string;
  businessName: string;
  category: SponsorCategory;
  ownerName: string;
  whatsappNumber: string;
  offerHeadline: string;
  offerTerms: string;
  discountBadge: string;
  logoUrl: string;
  imageUrl?: string;
  targetUrl?: string;
  packageId: SponsorPackageId;
  packageName: string;
  durationDays: number;
  isFoundingPrice: boolean;
  expectedAmount: number;
  paymentMethod: SponsorPaymentMethod;
  senderNumber: string;
  trxId: string;
  status: SponsorApplicationStatus;
  rejectionReason?: string;
  halalChecklist?: {
    businessHalal: boolean;
    offerReal: boolean;
    noHaramProducts: boolean;
    termsClear: boolean;
  };
  approvedCampaignId?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  createdAt: string;
}

export interface SponsorCouponDoc {
  id: string;
  campaignId: string;
  businessName: string;
  category: SponsorCategory;
  offerHeadline: string;
  offerTerms: string;
  discountBadge: string;
  logoUrl?: string;
  code: string;
  userId: string;
  memberName?: string;
  memberId?: string;
  status: SponsorCouponStatus;
  expiryDate: string;
  claimedAt: string;
  redeemedAt?: string;
  redeemedBy?: string;
}

export interface SponsorLedgerEntryDoc {
  id: string;
  campaignId: string;
  applicationId?: string;
  businessName: string;
  packageId: SponsorPackageId;
  packageName: string;
  expectedAmount: number;
  paidAmount: number;
  dueAmount: number;
  paymentStatus: SponsorPaymentStatus;
  paymentMethod: SponsorPaymentMethod | 'Manual' | 'Cash';
  senderNumber?: string;
  trxId?: string;
  receiptNo: string;
  startDate: string;
  endDate: string;
  recordedAt: string;
  recordedBy: string;
  notes?: string;
}

export interface SponsorPinDoc {
  campaignId: string;
  businessName: string;
  pin: string;
  pinHash: string;
  recordToken?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface SponsorRecordTokenDoc {
  token: string;
  campaignId: string;
  active: boolean;
  createdAt: string;
  revokedAt?: string;
  createdBy?: string;
}

export interface SponsorRedemptionLogDoc {
  id: string;
  couponId: string;
  couponCode: string;
  campaignId: string;
  businessName: string;
  offerHeadline?: string;
  discountBadge?: string;
  redeemedAt: string;
  redeemedVia: 'sponsor_pin' | 'admin';
  status: 'redeemed';
}

export interface SponsorDeletedLogDoc {
  id: string;
  recordType: 'campaign' | 'application' | 'clear_all';
  recordId: string;
  businessName: string;
  reason?: string;
  deletedBy: string;
  deletedAt: string;
  snapshotSummary?: Record<string, any>;
}

export interface SponsorPublicCouponRow {
  code: string;
  status: SponsorCouponStatus;
  claimedAt: string;
  redeemedAt?: string | null;
  expiryDate: string;
}

export interface SponsorPublicRecordResponse {
  campaignId: string;
  businessName: string;
  category: string;
  offerHeadline: string;
  offerTerms: string;
  discountBadge: string;
  logoUrl: string;
  imageUrl: string;
  packageId: SponsorPackageId;
  packageName: string;
  startDate: string;
  endDate: string;
  status: 'active' | 'paused' | 'completed' | 'expired';
  impressions: number;
  clicks: number;
  claimsCount: number;
  redeemedCount: number;
  payment: {
    receiptNo: string;
    expectedAmount: number;
    paidAmount: number;
    dueAmount: number;
    paymentStatus: SponsorPaymentStatus;
    paymentMethod: string;
    trxId: string;
    recordedAt: string;
    notes?: string;
  };
  coupons: SponsorPublicCouponRow[];
  verifyPath: string;
}

export interface LiveSponsoredCampaign {
  id: string;
  companyName: string;
  dealValue: number;
  paidAmount?: number;
  dueAmount?: number;
  paymentStatus?: SponsorPaymentStatus;
  paymentMethod?: string;
  senderNumber?: string;
  trxId?: string;
  receiptNo?: string;
  packageId?: SponsorPackageId;
  applicationId?: string;
  campaignType: 'Premium Partner' | 'Strategic Collab' | 'Community Sponsor';
  promotionText: string;
  specialOffer?: string;
  offerTerms?: string;
  status: 'active' | 'paused' | 'completed';
  impressions: number;
  clicks?: number;
  claimsCount?: number;
  redeemedCount?: number;
  startDate: string;
  endDate: string;
  logoUrl?: string;
  imageUrl?: string;
  targetUrl?: string;
  placement?: 'all' | 'entrance_popup' | 'deals_hero' | 'featured_carousel' | 'partner_grid';
  targetAudience?: 'all' | 'standard' | 'bronze' | 'silver' | 'gold' | 'active_borrowers' | 'depositors';
  priority?: number;
  isPinned?: boolean;
  category?: string;
  discountBadge?: string;
  ctaLabel?: string;
  accentColor?: string;
  maxImpressions?: number;
  frequencyCapHours?: number;
  isSponsored?: boolean;
  updatedAt?: string;
  createdBy?: string;
}

export interface EffectivePackagePrice {
  packageId: SponsorPackageId;
  activePrice: number;
  regularPrice: number;
  foundingPrice: number;
  isFoundingActive: boolean;
  remainingFoundingSlots: number;
  durationDays: number;
}
