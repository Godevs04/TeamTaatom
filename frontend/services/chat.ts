import api from './api';
import logger from '../utils/logger';
import { parseError } from '../utils/errorCodes';

export interface ChatAttachment {
  type: 'image' | 'video' | 'file' | 'post';
  url?: string;
  thumbnailUrl?: string;
  fileName?: string;
  fileSize?: number;
  mimeType?: string;
  duration?: number;
  width?: number;
  height?: number;
  storageKey?: string;
  // For shared posts
  postId?: string;
  postPreview?: {
    caption: string;
    imageUrl: string;
    authorName: string;
    authorProfilePic: string;
  };
}

export interface ChatMessage {
  _id: string;
  sender: string;
  text: string;
  attachments?: ChatAttachment[];
  timestamp: string;
  seen: boolean;
  seenBy?: string[];
  senderName?: string;
  senderProfilePic?: string;
}

export interface Chat {
  _id: string;
  participants: Array<{
    _id: string;
    fullName: string;
    profilePic: string;
  }>;
  messages: ChatMessage[];
  type?: 'user_chat' | 'admin_support' | 'connect_page';
  connectPageId?: {
    _id: string;
    name: string;
    profileImage: string;
    followerCount: number;
  } | null;
  updatedAt: string;
  createdAt: string;
}

export interface ChatListResponse {
  chats: Chat[];
}

export interface ChatResponse {
  chat: Chat;
}

export interface MessagesResponse {
  messages: ChatMessage[];
}

export interface ChatLinkPreview {
  url: string;
  title: string;
  description: string;
  image: string;
  siteName: string;
}

const linkPreviewCache = new Map<string, ChatLinkPreview>();

export const fetchChatLinkPreview = async (url: string): Promise<ChatLinkPreview | null> => {
  const key = String(url || '').trim();
  if (!key) return null;
  const cached = linkPreviewCache.get(key);
  if (cached) return cached;
  try {
    const response = await api.get('/api/v1/chat/link-preview', { params: { url: key } });
    const preview = response.data?.preview as ChatLinkPreview | undefined;
    if (!preview?.url) return null;
    linkPreviewCache.set(key, preview);
    return preview;
  } catch (error: any) {
    logger.warn('fetchChatLinkPreview', error);
    return null;
  }
};

/**
 * List all chats for the current user
 */
export const listChats = async (): Promise<ChatListResponse> => {
  try {
    const response = await api.get('/api/v1/chat');
    return response.data;
  } catch (error: any) {
    logger.error('listChats', error);
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

/**
 * Get a specific chat between current user and another user
 */
export const getChat = async (otherUserId: string): Promise<ChatResponse> => {
  try {
    const response = await api.get(`/api/v1/chat/${otherUserId}`);
    return response.data;
  } catch (error: any) {
    logger.error('getChat', error);
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

/**
 * Get messages for a specific chat
 */
export const getMessages = async (otherUserId: string): Promise<MessagesResponse> => {
  try {
    const response = await api.get(`/api/v1/chat/${otherUserId}/messages`);
    return response.data;
  } catch (error: any) {
    logger.error('getMessages', error);
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

/**
 * Send a message in a chat (1:1)
 */
export const sendMessage = async (
  otherUserId: string,
  text: string,
  attachments?: ChatAttachment[]
): Promise<{ success: boolean; message: any }> => {
  try {
    const body: { text?: string; attachments?: ChatAttachment[] } = {};
    if (text) body.text = text;
    if (attachments && attachments.length > 0) body.attachments = attachments;
    const response = await api.post(`/api/v1/chat/${otherUserId}/messages`, body);
    return response.data;
  } catch (error: any) {
    logger.error('sendMessage', error);
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

/**
 * Send a message to a group/room chat
 */
export const sendMessageToRoom = async (
  chatId: string,
  text: string,
  attachments?: ChatAttachment[]
): Promise<{ success: boolean; message: any }> => {
  try {
    const body: { text?: string; attachments?: ChatAttachment[] } = {};
    if (text) body.text = text;
    if (attachments && attachments.length > 0) body.attachments = attachments;
    const response = await api.post(`/api/v1/chat/room/${chatId}/messages`, body);
    return response.data;
  } catch (error: any) {
    logger.error('sendMessageToRoom', error);
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

/**
 * Upload media/files for chat attachments
 * Returns array of attachment metadata ready to be sent with a message
 */
export const uploadChatMedia = async (
  files: Array<{ uri: string; name: string; type: string; duration?: number; width?: number; height?: number }>
): Promise<{ attachments: ChatAttachment[] }> => {
  try {
    const formData = new FormData();
    files.forEach((file) => {
      formData.append('files', {
        uri: file.uri,
        name: file.name,
        type: file.type,
      } as any);
    });

    // Send media metadata as JSON so backend can include it in attachments
    const metadata = files.map((file) => ({
      name: file.name,
      duration: file.duration,
      width: file.width,
      height: file.height,
    }));
    formData.append('metadata', JSON.stringify(metadata));

    const response = await api.post('/api/v1/chat/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 600000, // 10 minutes timeout for file uploads (can include large video files)
    });
    return response.data;
  } catch (error: any) {
    logger.error('uploadChatMedia', error);
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

/**
 * Share/forward a post to a chat
 */
export const sharePostToChat = async (
  postId: string,
  target: { otherUserId?: string; chatId?: string }
): Promise<{ success: boolean; message: any }> => {
  try {
    const response = await api.post('/api/v1/chat/share-post', {
      postId,
      ...target,
    });
    return response.data;
  } catch (error: any) {
    logger.error('sharePostToChat', error);
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

/**
 * Mark all messages as seen in a chat
 */
export const markAllMessagesSeen = async (otherUserId: string): Promise<{ success: boolean; message: string }> => {
  try {
    const response = await api.post(`/api/v1/chat/${otherUserId}/mark-all-seen`);
    return response.data;
  } catch (error: any) {
    logger.error('markAllMessagesSeen', error);
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

// Clear all messages in a chat
export const clearChat = async (otherUserId: string): Promise<{ success: boolean; message: string }> => {
  try {
    const response = await api.delete(`/api/v1/chat/${otherUserId}/messages`);
    return response.data;
  } catch (error: any) {
    logger.error('clearChat', error);
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

// Mute or unmute chat notifications
export const toggleMuteChat = async (otherUserId: string): Promise<{ success: boolean; muted: boolean; message: string }> => {
  try {
    const response = await api.post(`/chat/${otherUserId}/mute`);
    return response.data;
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

// Get mute status for a chat
export const getMuteStatus = async (otherUserId: string): Promise<{ muted: boolean }> => {
  try {
    const response = await api.get(`/chat/${otherUserId}/mute-status`);
    return response.data;
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

// Mute or unmute a group/room chat (connect page / community)
export const toggleMuteRoom = async (chatId: string): Promise<{ success: boolean; muted: boolean; message: string }> => {
  try {
    const response = await api.post(`/chat/room/${chatId}/mute`);
    return response.data;
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

// Get mute status for a group/room chat
export const getRoomMuteStatus = async (chatId: string): Promise<{ muted: boolean }> => {
  try {
    const response = await api.get(`/chat/room/${chatId}/mute-status`);
    return response.data;
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

/** Promote member to co-admin (owner) or nominate (co-admin). */
export const promoteGroupAdmin = async (chatId: string, userId: string) => {
  try {
    const response = await api.post(`/chat/room/${chatId}/admins/promote`, { userId });
    return response.data;
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

export const acceptGroupAdmin = async (chatId: string, userId: string) => {
  try {
    const response = await api.post(`/chat/room/${chatId}/admins/accept`, { userId });
    return response.data;
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

export const rejectGroupAdmin = async (chatId: string, userId: string) => {
  try {
    const response = await api.post(`/chat/room/${chatId}/admins/reject`, { userId });
    return response.data;
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

export const demoteGroupAdmin = async (chatId: string, userId: string) => {
  try {
    const response = await api.post(`/chat/room/${chatId}/admins/demote`, { userId });
    return response.data;
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

/** Leave a connect group chat (also unfollows the community). Owner cannot leave. */
export const leaveGroupChat = async (chatId: string) => {
  try {
    const response = await api.post(`/chat/room/${chatId}/leave`);
    return response.data;
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

/** Admin/owner removes a member from the group (also unfollows them). */
export const removeGroupMember = async (chatId: string, userId: string) => {
  try {
    const response = await api.post(`/chat/room/${chatId}/members/remove`, { userId });
    return response.data as {
      pending?: boolean;
      removedUserId?: string;
      request?: AdminChangeRequest;
      pendingAdminChangeRequests?: AdminChangeRequest[];
      message?: string;
    };
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

export type GroupSendPermission = 'everyone' | 'admins' | 'owner';

export type AdminChangeRequest = {
  _id: string;
  type: 'send_permission' | 'remove_member';
  payload: {
    sendPermission?: GroupSendPermission | null;
    targetUserId?: string | null;
    targetName?: string;
  };
  requestedBy?: string | null;
  status: 'pending' | 'accepted' | 'rejected';
  createdAt?: string | null;
};

/** Who can send messages in a connect group (owner immediate; co-admin → host approval). */
export const updateGroupSendPermission = async (
  chatId: string,
  sendPermission: GroupSendPermission
) => {
  try {
    const response = await api.patch(`/chat/room/${chatId}/send-permission`, { sendPermission });
    return response.data as {
      sendPermission: GroupSendPermission;
      pending?: boolean;
      request?: AdminChangeRequest;
      pendingAdminChangeRequests?: AdminChangeRequest[];
      message?: string;
    };
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

export const acceptAdminChangeRequest = async (chatId: string, requestId: string) => {
  try {
    const response = await api.post(`/chat/room/${chatId}/admin-changes/accept`, { requestId });
    return response.data as {
      sendPermission?: GroupSendPermission;
      removedUserId?: string;
      pendingAdminChangeRequests?: AdminChangeRequest[];
    };
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

export const rejectAdminChangeRequest = async (chatId: string, requestId: string) => {
  try {
    const response = await api.post(`/chat/room/${chatId}/admin-changes/reject`, { requestId });
    return response.data as { pendingAdminChangeRequests?: AdminChangeRequest[] };
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};
