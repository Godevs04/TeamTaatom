import api from './api';
import logger from '../utils/logger';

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
    const res = await api.get('/api/v1/brand-campaigns/active');
    const data = res.data?.data || res.data;
    return (data?.campaign as BrandCampaignPayload) || null;
  } catch (error) {
    logger.debug('[brandCampaign] fetch active failed', error);
    return null;
  }
}

export async function dismissBrandCampaign(campaignId: string): Promise<void> {
  try {
    await api.post(`/api/v1/brand-campaigns/${campaignId}/dismiss`);
  } catch (error) {
    logger.debug('[brandCampaign] dismiss failed', error);
  }
}
