import { api } from './api'
import logger from '../utils/logger'
import { parseError } from '../utils/errorCodes'

export interface PendingReview {
  _id: string
  user: {
    _id: string
    fullName: string
    username: string
    email: string
    profilePic: string | null
  } | null
  post: {
    _id: string
    caption: string
    imageUrl: string | null
    images: string[]
    createdAt: string
    type: 'photo' | 'short'
  } | null
  location: {
    address: string
    city: string
    country: string
    continent: string
    coordinates: {
      latitude: number
      longitude: number
    }
  }
  source: string
  verificationReason: string
  uploadedAt: string
  createdAt: string
}

export interface PendingReviewsResponse {
  reviews: PendingReview[]
  pagination: {
    page: number
    limit: number
    total: number
    totalPages: number
  }
}

export interface VerificationApiResponse {
  success?: boolean
  message?: string
  data?: unknown
}

const unwrapPendingReviews = (payload: unknown): PendingReviewsResponse => {
  const body = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>
  const nested = body.data && typeof body.data === 'object' ? (body.data as Record<string, unknown>) : null
  const source = Array.isArray(nested?.reviews) ? nested : body
  const reviews = Array.isArray(source.reviews) ? (source.reviews as PendingReview[]) : null

  if (!reviews) {
    throw new Error('Invalid response format')
  }

  const paginationSource = (source.pagination && typeof source.pagination === 'object'
    ? source.pagination
    : {}) as Record<string, unknown>

  return {
    reviews,
    pagination: {
      page: Number(paginationSource.page) || 1,
      limit: Number(paginationSource.limit) || 20,
      total: Number(paginationSource.total) || reviews.length,
      totalPages: Number(paginationSource.totalPages) || 1
    }
  }
}

/**
 * Fetch pending travel verifications for admin review
 */
export const getPendingApprovals = async (
  page: number = 1,
  limit: number = 20
): Promise<PendingReviewsResponse> => {
  try {
    const response = await api.get('/api/v1/superadmin/tripscore/review/pending', {
      params: { page, limit }
    })

    return unwrapPendingReviews(response?.data)
  } catch (error) {
    logger.error('Failed to fetch pending approvals:', error)
    throw parseError(error)
  }
}

/**
 * Approve a travel verification
 */
export const approveVerification = async (contentId: string): Promise<VerificationApiResponse> => {
  try {
    const response = await api.post(
      `/api/v1/superadmin/tripscore/review/${contentId}/approve`
    )

    if (!response?.data) {
      throw new Error('Invalid response format')
    }

    return response.data
  } catch (error) {
    logger.error('Failed to approve verification:', error)
    throw parseError(error)
  }
}

/**
 * Reject a travel verification with reason
 */
export const rejectVerification = async (
  contentId: string,
  reason?: string
): Promise<VerificationApiResponse> => {
  try {
    const response = await api.post(
      `/api/v1/superadmin/tripscore/review/${contentId}/reject`,
      { reason }
    )

    if (!response?.data) {
      throw new Error('Invalid response format')
    }

    return response.data
  } catch (error) {
    logger.error('Failed to reject verification:', error)
    throw parseError(error)
  }
}

/**
 * Update trip visit details
 */
export const updateTripVisitDetails = async (
  contentId: string,
  updates: {
    country?: string
    continent?: string
    address?: string
    city?: string
    verificationReason?: string
    lat?: number
    lng?: number
  }
): Promise<VerificationApiResponse> => {
  try {
    const response = await api.patch(
      `/api/v1/superadmin/tripscore/review/${contentId}`,
      updates
    )

    if (!response?.data) {
      throw new Error('Invalid response format')
    }

    return response.data
  } catch (error) {
    logger.error('Failed to update trip visit:', error)
    throw parseError(error)
  }
}
