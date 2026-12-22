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
  bannerImage?: string;
  popupImage?: string;
  logoImage?: string;
  galleryImages?: string[];
  videoUrl?: string;
  imageFocalPoints?: CreativeFocalPoints;
  targetUrl?: string;
  applicantUid?: string;
  applicantEmail?: string;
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
  renewFromCampaignId?: string;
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
  redeemedByRole?: 'owner' | 'staff' | 'admin';
  redeemedByName?: string;
  redeemedDevice?: string;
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
  pin?: string;
  pinHash: string;
  pinHashAlgo?: 'scrypt' | 'sha256';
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
  memberFirstName?: string;
  redeemedAt: string;
  redeemedVia: 'sponsor_pin' | 'merchant_qr' | 'merchant_manual' | 'admin';
  verifiedByRole?: 'owner' | 'staff' | 'admin';
  verifiedByName?: string;
  verifiedByStaffId?: string;
  deviceInfo?: string;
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
  status: 'active' | 'paused' | 'completed' | 'draft';
  impressions: number;
  clicks?: number;
  claimsCount?: number;
  redeemedCount?: number;
  startDate: string;
  endDate: string;
  logoUrl?: string;
  imageUrl?: string;
  bannerImage?: string;
  popupImage?: string;
  logoImage?: string;
  galleryImages?: string[];
  videoUrl?: string;
  imageFocalPoints?: CreativeFocalPoints;
  hasPendingCreativeChange?: boolean;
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

export type MerchantRole = 'owner' | 'staff';

export interface SponsorStaffDoc {
  id: string;
  campaignId: string;
  name: string;
  pinHash: string;
  active: boolean;
  createdAt: string;
  createdBy: string;
  removedAt?: string;
}

export interface MerchantSessionDoc {
  id: string;
  tokenHash: string;
  campaignId: string;
  role: MerchantRole;
  staffId?: string;
  actorName: string;
  deviceInfo: string;
  createdAt: string;
  expiresAt: string;
  lastScanAt?: string;
  active: boolean;
  revokedAt?: string;
  revokedBy?: string;
}

export interface MerchantPinAttemptDoc {
  key: string;
  failedCount: number;
  lockedUntil?: string | null;
  updatedAt: string;
}

export interface MerchantPublicInfo {
  campaignId: string;
  campaignToken: string;
  businessName: string;
  category: string;
  logoUrl: string;
  offerHeadline: string;
  discountBadge: string;
  startDate: string;
  endDate: string;
  status: 'active' | 'paused' | 'completed' | 'expired';
  isExpired: boolean;
  isVerified: boolean;
}

export interface MerchantSessionView {
  sessionId: string;
  campaignId: string;
  role: MerchantRole;
  actorName: string;
  deviceInfo: string;
  expiresAt: string;
  lastScanAt?: string | null;
}

export interface MerchantRecentRedemption {
  id: string;
  couponCode: string;
  memberFirstName: string;
  offerHeadline: string;
  discountBadge: string;
  redeemedAt: string;
  verifiedByName: string;
  verifiedByRole: 'owner' | 'staff' | 'admin';
  deviceInfo: string;
  via: string;
}

export interface MerchantDeltaStat {
  current: number;
  previous: number;
  deltaPercent: number | null;
}

export interface MerchantHomeData {
  campaign: MerchantPublicInfo;
  session: MerchantSessionView;
  todayDateKey: string;
  todayRedeemed: MerchantDeltaStat;
  todayClaims: MerchantDeltaStat;
  recentVerifications: MerchantRecentRedemption[];
  activeCouponsCount: number;
}

export interface MerchantDashboardData {
  campaign: MerchantPublicInfo & {
    packageId: SponsorPackageId;
    packageName: string;
    offerTerms: string;
    imageUrl: string;
    paidAmount: number;
    dueAmount: number;
    expectedAmount: number;
    receiptNo: string;
    recordToken?: string;
    verifyPath: string;
    merchantPath: string;
  };
  daysProgress: {
    totalDays: number;
    elapsedDays: number;
    remainingDays: number;
    progressPercent: number;
    isExpired: boolean;
  };
  kpis: {
    views: MerchantDeltaStat;
    claims: MerchantDeltaStat;
    redeemed: MerchantDeltaStat;
  };
  funnel: {
    views: number;
    claims: number;
    redeemed: number;
    claimRate: number;
    visitRate: number;
    overallRate: number;
    claimsExceedViews: boolean;
  };
  chart7Days: Array<{
    dateKey: string;
    labelBn: string;
    views: number;
    claims: number;
    redeemed: number;
  }>;
  dailyAverageViews: number;
  recentRedemptions: MerchantRecentRedemption[];
  staffList: Array<{
    id: string;
    name: string;
    active: boolean;
    createdAt: string;
    redeemedCount: number;
  }>;
  activeSessions: Array<{
    id: string;
    role: MerchantRole;
    actorName: string;
    deviceInfo: string;
    createdAt: string;
    expiresAt: string;
    lastScanAt?: string | null;
    isCurrent: boolean;
  }>;
  coupons: Array<{
    id: string;
    code: string;
    fallbackCode: string;
    memberFirstName: string;
    status: SponsorCouponStatus;
    claimedAt: string;
    redeemedAt?: string | null;
    expiryDate: string;
    verifiedByName?: string;
    verifiedByRole?: string;
  }>;
}

export interface MerchantScanPreview {
  previewToken: string;
  couponId: string;
  code: string;
  fallbackCode: string;
  offerHeadline: string;
  discountBadge: string;
  memberFirstName: string;
  expiryDate: string;
  businessName: string;
}

export interface AdminMerchantCampaignSummary {
  campaignId: string;
  activeSessionCount: number;
  lastScanAt: string | null;
  staffCount: number;
}

export interface CreativeFocalPoint {
  x: number; // 0-100 percent
  y: number; // 0-100 percent
}

export interface CreativeFocalPoints {
  banner?: CreativeFocalPoint;
  popup?: CreativeFocalPoint;
  logo?: CreativeFocalPoint;
}

export interface CampaignCreativesBundle {
  bannerImage: string;
  popupImage: string;
  logoImage: string;
  galleryImages: string[];
  videoUrl: string;
  imageFocalPoints: CreativeFocalPoints;
}

export type MerchantMemberStatus = 'active' | 'revoked';

export interface MerchantMemberDoc {
  id: string;
  campaignId: string;
  businessId: string;
  uid: string;
  role: MerchantRole;
  status: MerchantMemberStatus;
  invitedEmail?: string;
  memberEmail?: string;
  memberName?: string;
  linkedAt: string;
  linkedBy: string;
  revokedAt?: string;
  revokedBy?: string;
}

export interface MerchantInviteDoc {
  id: string;
  campaignId: string;
  businessName: string;
  invitedEmail: string;
  role: 'staff';
  status: 'pending' | 'accepted' | 'revoked';
  createdByUid: string;
  createdAt: string;
  acceptedByUid?: string;
  acceptedAt?: string;
  revokedAt?: string;
}

export interface CreativeChangeRequestDoc {
  id: string;
  campaignId: string;
  businessName: string;
  status: 'pending' | 'approved' | 'rejected';
  submittedByUid: string;
  submittedByRole: MerchantRole;
  submittedAt: string;
  beforeCreatives: CampaignCreativesBundle;
  afterCreatives: CampaignCreativesBundle;
  reviewedBy?: string;
  reviewedAt?: string;
  rejectionReason?: string;
}

export interface PopupSeenStateDoc {
  userId: string;
  campaignId: string;
  lastShownDateKey: string;
  dismissedDateKey?: string | null;
  permanentlyHidden: boolean;
  permanentReason?: 'claimed' | null;
  updatedAt: string;
}

export interface MyBusinessSummary {
  campaignId: string;
  campaignToken: string;
  businessName: string;
  logoImage: string;
  role: MerchantRole;
  status: 'live' | 'paused' | 'expired';
  isExpired: boolean;
  endDate: string;
  todayClaims?: number; // undefined/omitted for staff
  todayRedeemed: number;
}
