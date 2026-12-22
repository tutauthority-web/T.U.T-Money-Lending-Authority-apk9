import { auth } from '../firebase';

export interface ClientLinkCheckEntry {
  ok: boolean;
  status: number;
  errorCode?: string;
  message: string;
  url: string;
  isExpired?: boolean;
  tokenVersion?: number;
  isLegacy?: boolean;
}

export interface ClientCampaignLinksTestReport {
  campaignId: string;
  businessName: string;
  ok: boolean;
  linksStatus: 'healthy' | 'reissue_required';
  links: {
    record: ClientLinkCheckEntry;
    merchant: ClientLinkCheckEntry;
    verify: ClientLinkCheckEntry;
  };
}

export interface ClientAuditItem {
  campaignId: string;
  businessName: string;
  status: string;
  linksStatus: 'healthy' | 'repaired' | 'reissue_required';
  recordTokenPresent: boolean;
  merchantTokenPresent: boolean;
  recordVersion?: number;
  merchantVersion?: number;
  plainTokenRemovedFromCampaign?: boolean;
  reason?: string;
  repairedActions: string[];
}

export interface ClientTokenAuditResponse {
  success: boolean;
  report: {
    totalCampaigns: number;
    alreadyHealthy: number;
    repaired: number;
    reissueRequired: number;
    auditedAt: string;
    items: ClientAuditItem[];
  };
  failures?: {
    total: number;
    last24h: number;
    byReason: Record<string, number>;
    recent: Array<{
      tokenPreview: string;
      expectedType: string;
      reasonCode: string;
      endpoint: string;
      campaignId?: string;
      createdAt: string;
    }>;
  };
}

async function getAdminAuthHeaders(): Promise<Record<string, string>> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) {
    throw new Error('অ্যাডমিন লগইন সেশন পাওয়া যায়নি। আবার লগইন করুন।');
  }
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`
  };
}

export async function ensureCampaignTokensClient(
  campaignId: string,
  activate: boolean = false
): Promise<{
  recordToken: string;
  merchantToken: string;
  urls: { record: string; merchant: string; verify: string };
  testReport: ClientCampaignLinksTestReport;
}> {
  const headers = await getAdminAuthHeaders();
  const resp = await fetch('/api/sponsorship/admin/ensure-tokens', {
    method: 'POST',
    headers,
    body: JSON.stringify({ campaignId, activate })
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.success) {
    throw new Error(data?.message || 'টোকেন তৈরি করা যায়নি — ক্যাম্পেইনটি খসড়া (draft) অবস্থায় আছে।');
  }
  return {
    recordToken: String(data.recordToken || ''),
    merchantToken: String(data.merchantToken || ''),
    urls: data.urls,
    testReport: data.testReport
  };
}

export async function reissueCampaignTokensClient(
  campaignId: string,
  which: 'record' | 'merchant' | 'both' = 'both'
): Promise<{
  recordToken: string;
  merchantToken: string;
  revokedCount: number;
  urls: { record: string; merchant: string; verify: string };
  testReport: ClientCampaignLinksTestReport;
}> {
  const headers = await getAdminAuthHeaders();
  const resp = await fetch('/api/sponsorship/admin/reissue-tokens', {
    method: 'POST',
    headers,
    body: JSON.stringify({ campaignId, which })
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.success) {
    throw new Error(data?.message || 'লিংক পুনরায় ইস্যু করা যায়নি।');
  }
  return {
    recordToken: String(data.recordToken || ''),
    merchantToken: String(data.merchantToken || ''),
    revokedCount: Number(data.revokedCount || 0),
    urls: data.urls,
    testReport: data.testReport
  };
}

export async function testCampaignLinksClient(
  campaignId: string
): Promise<ClientCampaignLinksTestReport> {
  const headers = await getAdminAuthHeaders();
  const resp = await fetch('/api/sponsorship/admin/test-links', {
    method: 'POST',
    headers,
    body: JSON.stringify({ campaignId })
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.success || !data?.testReport) {
    throw new Error(data?.message || 'লিংক পরীক্ষা করা যায়নি।');
  }
  return data.testReport as ClientCampaignLinksTestReport;
}

export async function fetchTokenAuditReportClient(): Promise<ClientTokenAuditResponse> {
  const headers = await getAdminAuthHeaders();
  const resp = await fetch('/api/sponsorship/admin/token-audit', { headers });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.success || !data?.report) {
    throw new Error(data?.message || 'অডিট রিপোর্ট লোড করা যায়নি।');
  }
  return data as ClientTokenAuditResponse;
}

export async function runTokenAuditRepairClient(): Promise<ClientTokenAuditResponse> {
  const headers = await getAdminAuthHeaders();
  const resp = await fetch('/api/sponsorship/admin/token-audit/repair', {
    method: 'POST',
    headers
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.success || !data?.report) {
    throw new Error(data?.message || 'অডিট ও মেরামত সম্পন্ন করা যায়নি।');
  }
  return data as ClientTokenAuditResponse;
}
