import { api } from "./axios";

export type BrandCampaignPayload = {
  _id: string;
  title?: string;
  headline: string;
  body: string;
  category: string;
  heroImageUrl?: string;
  avatarImageUrl?: string;
  ctaLabel?: string;
  ctaUrl?: string;
  endsAt?: string | null;
  publishedAt?: string | null;
};

export async function fetchActiveBrandCampaign(): Promise<BrandCampaignPayload | null> {
  try {
    const res = await api.get("/brand-campaigns/active");
    const data = res.data?.data || res.data;
    return (data?.campaign as BrandCampaignPayload) || null;
  } catch {
    return null;
  }
}

export async function dismissBrandCampaign(campaignId: string): Promise<void> {
  try {
    await api.post(`/brand-campaigns/${campaignId}/dismiss`);
  } catch {
    /* ignore */
  }
}
