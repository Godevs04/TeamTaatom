import { removeStoredUserData } from '../utils/secureUserStorage';
import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { createPerformanceInterceptor } from '../utils/performance';
import { getApiBaseUrl } from '../utils/config';
import logger from '../utils/logger';
import { parseError } from '../utils/errorCodes';
import * as Sentry from '@sentry/react-native';
import NetInfo from '@react-native-community/netinfo';
import { clearCachedAuthToken, getCachedAuthToken, setCachedAuthToken } from '../utils/authTokenCache';


// Store CSRF token in memory (updated from response headers)
let csrfToken: string | null = null;

// Token refresh variables to prevent concurrent refresh calls
let isRefreshing = false;
let failedQueue: Array<{
  resolve: (token: string) => void;
  reject: (err: any) => void;
}> = [];

// Offline queue variables to store requests that failed during offline/timeout
let offlineQueue: Array<{
  config: any;
  resolve: (value: any) => void;
  reject: (reason: any) => void;
}> = [];

let wasOffline = false;

// Monitor network connection state. Upon reconnect, replay failed requests.
NetInfo.addEventListener((state) => {
  const isOnline = !!state.isConnected && state.isInternetReachable !== false;
  if (isOnline && wasOffline) {
    logger.debug('[API] Network reconnected, flushing offline queue...');
    flushOfflineQueue();
  }
  wasOffline = !isOnline;
});

const flushOfflineQueue = async () => {
  const queueToProcess = [...offlineQueue];
  offlineQueue = [];
  
  for (const request of queueToProcess) {
    try {
      logger.debug(`[API] Replaying queued offline request: ${request.config.url}`);
      const config = { ...request.config, _retry: false };
      const response = await api(config);
      request.resolve(response);
    } catch (error) {
      logger.error(`[API] Failed replaying queued offline request: ${request.config.url}`, error);
      request.reject(error);
    }
  }
};

const processQueue = (error: any, token: string | null = null) => {
  failedQueue.forEach((prom) => {
    if (error) {
      prom.reject(error);
    } else {
      prom.resolve(token!);
    }
  });
  failedQueue = [];
};

// Create axios instance - baseURL will be updated dynamically in interceptor
// Use getApiBaseUrl() to ensure fresh URL on every request
const initialBaseUrl = getApiBaseUrl();
const api = axios.create({
  baseURL: initialBaseUrl, // Get fresh URL at creation time
  timeout: 10000,
  headers: {
    'Content-Type': 'application/json',
  },
  withCredentials: true, // Include cookies for web (httpOnly cookies)
});

// Log initial baseURL for debugging
if (Platform.OS === 'web') {
  logger.debug(`[API] 🚀 Initialized with baseURL: ${initialBaseUrl}`);
  logger.debug(`[API] 🚀 Environment check - EXPO_PUBLIC_API_BASE_URL:`, process.env.EXPO_PUBLIC_API_BASE_URL);
}

// Add performance monitoring interceptor
const performanceInterceptor = createPerformanceInterceptor();
api.interceptors.request.use(performanceInterceptor.request);
api.interceptors.response.use(performanceInterceptor.response, performanceInterceptor.error);

// Request interceptor to add auth token and throttling
api.interceptors.request.use(
  async (config) => {
    try {
      // CRITICAL: Update baseURL dynamically on every request for web auto-detection
      // This ensures we always use the correct IP, even if it changes
      const dynamicBaseUrl = getApiBaseUrl();
      if (config.baseURL !== dynamicBaseUrl) {
        config.baseURL = dynamicBaseUrl;
        if (process.env.NODE_ENV === 'development' && Platform.OS === 'web') {
          logger.debug(`[API] 🔄 Updated baseURL to: ${dynamicBaseUrl}`);
        }
      }
      
      // Log requests in development
      logger.debug('API Request', { method: config.method?.toUpperCase(), url: config.url, baseURL: config.baseURL });

      // Add Sentry breadcrumb for every API call — traces the path to a crash
      Sentry.addBreadcrumb({
        category: 'api',
        message: `${config.method?.toUpperCase()} ${config.url}`,
        level: 'info',
        data: { baseURL: config.baseURL },
      });
      

      
      // For web: httpOnly cookies are sent automatically with withCredentials: true
      // For mobile: Get token from AsyncStorage
      if (Platform.OS !== 'web') {
        // Mobile: read token from memory after the first AsyncStorage load.
        const token = await getCachedAuthToken();
        if (token) {
          config.headers.Authorization = `Bearer ${token}`;
        }
      }
      // Web: Cookies are sent automatically with withCredentials: true - no manual token needed
      
      // Add platform header for backend to detect web vs mobile
      config.headers['X-Platform'] = Platform.OS;
      
      // Add CSRF token for web (always read from cookie - it's updated on every response)
      if (Platform.OS === 'web' && typeof document !== 'undefined') {
        // Always read from cookie (backend updates it on every response)
        const token = document.cookie
          .split('; ')
          .find(row => row.startsWith('csrf-token='))
          ?.split('=')[1];
        
        // Fallback to memory if cookie not available
        const finalToken = token || csrfToken;
        
        if (finalToken) {
          config.headers['X-CSRF-Token'] = finalToken;
        } else if (['POST', 'PUT', 'DELETE', 'PATCH'].includes(config.method?.toUpperCase() || '')) {
          // For state-changing requests, we need CSRF token
          // If not found, log warning (but don't block - backend will handle it)
          logger.warn('CSRF token not found', { method: config.method, url: config.url });
        }
      }
    } catch (error) {
      logger.error('Error getting auth token:', error);
    }
    return config;
  },
  async (error) => {
    // Report errors using centralized error reporter
    try {
      const { reportApiError } = require('../utils/errorReporter');
      if (reportApiError) {
        if (error.response) {
          // Server responded with error
          const parsedError = parseError(error);
          reportApiError(error, {
            url: error.config?.url,
            method: error.config?.method,
            statusCode: error.response.status,
            requestData: error.config?.data,
            responseData: error.response.data,
            errorCode: parsedError.code,
          });
        } else if (error.request) {
          // Request made but no response (network error)
          reportApiError(error, {
            url: error.config?.url,
            method: error.config?.method,
            errorCode: 'NETWORK_ERROR',
          });
        }
      }
    } catch (reporterError) {
      // Fallback to crash reporting if errorReporter not available
      if (error.response) {
        const { captureException } = await import('./crashReporting');
        captureException(new Error(`API Error: ${error.response.status} - ${error.config?.url}`), {
          status: error.response.status,
          url: error.config?.url,
          method: error.config?.method,
          data: error.response.data,
        });
      } else if (error.request) {
        const { captureException } = await import('./crashReporting');
        captureException(new Error(`Network Error: ${error.config?.url}`), {
          url: error.config?.url,
          method: error.config?.method,
        });
      }
    }
    return Promise.reject(error);
  }
);

// Response interceptor to handle errors and retry logic
api.interceptors.response.use(
  (response) => {
    // Store CSRF token from response header for web
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const tokenFromHeader = response.headers['x-csrf-token'];
      if (tokenFromHeader) {
        // Store in memory for immediate use
        csrfToken = tokenFromHeader;
        // Also store in cookie as backup
        document.cookie = `csrf-token=${tokenFromHeader}; path=/; SameSite=Lax; max-age=3600`;
      }
    }
    
    // Log non-200 responses
    if (response.status !== 200) {
      logger.debug('API Response', { status: response.status, url: response.config.url });
    }
    
    return response;
  },
  async (error) => {
    if (axios.isCancel(error)) {
      logger.debug('[API] Request cancelled via AbortController/CancelToken');
      return Promise.reject(error);
    }
    const originalRequest = error.config;

    // Add Sentry breadcrumb for API errors
    Sentry.addBreadcrumb({
      category: 'api.error',
      message: `${originalRequest?.method?.toUpperCase()} ${originalRequest?.url} failed`,
      level: 'error',
      data: {
        status: error.response?.status,
        message: error.response?.data?.error?.message || error.message,
      },
    });

    // Handle 401 Unauthorized - token expired or invalid
    if (error.response?.status === 401 && !originalRequest._retry && !(originalRequest as any)._skipAuthRefresh) {
      // Don't try to refresh if this IS the refresh endpoint (prevent infinite loop)
      if (originalRequest.url?.includes('/auth/refresh')) {
        // Refresh endpoint failed - clear auth
        // Clear token from AsyncStorage (mobile) or rely on backend to clear httpOnly cookie (web)
        await clearCachedAuthToken();
        await removeStoredUserData();
        return Promise.reject(error);
      }
      
      // Don't try to refresh if endpoint doesn't exist (404)
      if (error.response?.status === 404 && originalRequest.url?.includes('/auth/refresh')) {
        // Refresh endpoint doesn't exist - don't retry
        return Promise.reject(error);
      }
      
      // Don't retry delete account requests - password errors should fail immediately
      if (originalRequest.url?.includes('/users/me') && originalRequest.method?.toLowerCase() === 'delete') {
        // This is likely a password error, not an auth error - don't retry
        return Promise.reject(error);
      }
      
      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        })
          .then((token) => {
            originalRequest.headers['Authorization'] = `Bearer ${token}`;
            return api(originalRequest);
          })
          .catch((err) => {
            return Promise.reject(err);
          });
      }

      originalRequest._retry = true;
      isRefreshing = true;
      
      // Try to refresh token (only for non-auth endpoints that need auth)
      if (!originalRequest.url?.includes('/auth/')) {
        try {
          // Try to refresh token (mark config to prevent infinite loop)
          const refreshConfig: any = { _skipAuthRefresh: true };
          const refreshResponse = await api.post('/api/v1/auth/refresh', {}, refreshConfig);
          const { token } = refreshResponse.data;
          
          if (token) {
            // Update token in storage
            // For web: Backend should set httpOnly cookie, but store in AsyncStorage for socket.io compatibility
            // For mobile: Store in AsyncStorage
            await setCachedAuthToken(token);
            
            // Update socket token if connected
            try {
              const { socketService } = await import('./socket');
              // Reconnect socket with new token
              await socketService.disconnect();
              await socketService.connect();
            } catch (socketError) {
              // Ignore socket errors
            }
            
            // Resolve queued requests with new token
            processQueue(null, token);
            
            // Retry original request with new token
            originalRequest.headers['Authorization'] = `Bearer ${token}`;
            originalRequest._retry = false; // Reset retry flag for the retry
            isRefreshing = false;
            return api(originalRequest);
          }
        } catch (refreshError: any) {
          // Reject queued requests
          processQueue(refreshError, null);
          isRefreshing = false;

          // If refresh endpoint doesn't exist (404), don't clear auth - just reject
          if (refreshError.response?.status === 404) {
            // Refresh endpoint not implemented - just reject without clearing auth
            return Promise.reject(error);
          }
          
          // Only clear auth credentials if the server explicitly rejected the refresh token (400, 401, 403)
          // Do not clear on network errors, timeouts, or server errors (5xx)
          const isAuthFailure = refreshError.response && 
            (refreshError.response.status === 400 || 
             refreshError.response.status === 401 || 
             refreshError.response.status === 403);

          if (isAuthFailure) {
            logger.warn('[API] Refresh token explicitly rejected. Clearing credentials.', { status: refreshError.response.status });
            // Refresh failed - clear auth
            // For web: Backend should clear httpOnly cookie, but also clear AsyncStorage
            // For mobile: Clear AsyncStorage
            await clearCachedAuthToken();
            await removeStoredUserData();
            
            // Disconnect socket
            try {
              const { socketService } = await import('./socket');
              await socketService.disconnect();
            } catch (socketError) {
              // Ignore socket errors
            }
            
            // Don't redirect here - let the app handle it
            return Promise.reject(error);
          } else {
            // Network error, timeout, or server error (5xx). Keep local auth intact.
            logger.debug('[API] Refresh token request encountered a connection/server issue. Keeping credentials.', {
              status: refreshError.response?.status,
              message: refreshError.message
            });
            // Reject with the network/timeout refreshError instead of the original 401 error
            // so upstream callers handle it as a connectivity issue rather than a session expiration.
            return Promise.reject(refreshError);
          }
        }
      }
      
      // For auth endpoints or if refresh failed, just reject
      isRefreshing = false;
      return Promise.reject(error);
    }
    
    // Parse and log errors (skip 400, 409, and 401 on refresh to reduce noise)
    const isRefresh401 = error.response?.status === 401 && error.config?.url?.includes('/auth/refresh');
    const isAuth401 = error.response?.status === 401 && error.config?.url?.includes('/auth/');
    
    const isTimeout = error.code === 'ECONNABORTED' || (error.message && error.message.toLowerCase().includes('timeout'));
    const isNetworkError = !error.response && error.request;
    
    if (error.response?.status !== 400 && error.response?.status !== 409 && !isRefresh401 && !isNetworkError && !isTimeout) {
      const parsedError = parseError(error);
      // Only log as error if it's not an expected auth error
      if (!isAuth401) {
        // Use centralized error reporter for better Sentry reporting
        try {
          const { reportApiError } = require('../utils/errorReporter');
          if (reportApiError) {
            reportApiError(error, {
              url: error.config?.url,
              method: error.config?.method,
              statusCode: error.response?.status,
              requestData: error.config?.data,
              responseData: error.response?.data,
              errorCode: parsedError.code,
            });
          }
        } catch (reporterError) {
          // Fallback to logger if errorReporter not available
          const errorMessage = `${parsedError.code}: ${parsedError.message}`;
          const errorToLog = new Error(errorMessage);
          logger.error('API Error:', errorToLog, {
            code: parsedError.code,
            message: parsedError.message,
            userMessage: parsedError.userMessage,
            url: error.config?.url,
            status: error.response?.status,
          });
        }
      } else {
        // Log auth errors as debug to reduce noise
        logger.debug('API Auth Error:', { code: parsedError.code, url: error.config?.url });
      }
      error.parsedError = parsedError;
    } else {
      // Still parse errors for 400/409/refresh-401 but don't log as errors
      const parsedError = parseError(error);
      error.parsedError = parsedError;
      if (isRefresh401) {
        // Refresh token expired - this is expected, just debug log
        logger.debug('Refresh token expired or invalid:', error.config?.url);
      }
    }
    
    // Handle rate limiting (429) with retry logic
    if (error.response?.status === 429 && !originalRequest._retry) {
      originalRequest._retry = true;
      originalRequest._retryCount = (originalRequest._retryCount || 0) + 1;
      
      // Maximum retry attempts
      const maxRetries = 3;
      if (originalRequest._retryCount <= maxRetries) {
        // Exponential backoff: 1s, 2s, 4s
        const delay = Math.pow(2, originalRequest._retryCount - 1) * 1000;
        logger.debug(`Rate limited, retrying in ${delay}ms (attempt ${originalRequest._retryCount}/${maxRetries})`);
        
        await new Promise(resolve => setTimeout(resolve, delay));
        return api(originalRequest);
      } else {
        logger.error('Max retries reached for rate limiting');
        return Promise.reject(new Error('Too many requests. Please try again later.'));
      }
    }
    
    // Handle server errors (5xx) with retry logic for GET requests
    if (error.response?.status >= 500 && error.response?.status < 600 && !originalRequest._retry) {
      // Only retry GET requests (safe to retry)
      const isGetRequest = originalRequest.method?.toUpperCase() === 'GET';
      if (isGetRequest) {
        originalRequest._retry = true;
        originalRequest._retryCount = (originalRequest._retryCount || 0) + 1;
        
        const maxRetries = 2; // Fewer retries for server errors
        if (originalRequest._retryCount <= maxRetries) {
          // Exponential backoff: 2s, 4s
          const delay = Math.pow(2, originalRequest._retryCount) * 1000;
          logger.debug(`Server error ${error.response.status}, retrying in ${delay}ms (attempt ${originalRequest._retryCount}/${maxRetries})`);
          
          await new Promise(resolve => setTimeout(resolve, delay));
          return api(originalRequest);
        }
      }
    }
    
    // Handle network errors (no response) or timeouts (ECONNABORTED)
    if ((isNetworkError || isTimeout) && originalRequest) {
      // Check network status to see if we're offline
      let isOffline = false;
      try {
        const state = await NetInfo.fetch();
        isOffline = !state.isConnected || state.isInternetReachable === false;
      } catch (err) {
        logger.warn('Failed to fetch NetInfo status in error interceptor:', err);
      }

      const isGetRequest = originalRequest.method?.toUpperCase() === 'GET';

      // If offline and it's a non-GET request, queue the request for replaying when network is restored.
      // Do NOT queue requests that failed due to timeout when the device is online (as there is no reconnect event to flush them).
      if (isOffline && !isGetRequest && !(originalRequest as any).skipQueue) {
        // Prevent offline queue from leaking memory by growing without bound
        if (offlineQueue.length >= 20) {
          logger.warn('[API] Offline queue full, rejecting request');
          return Promise.reject(new Error('Network offline. Please try again later.'));
        }
        logger.debug(`[API] Request failed due to offline. Queuing non-GET: ${originalRequest.url}`);
        return new Promise((resolve, reject) => {
          offlineQueue.push({
            config: originalRequest,
            resolve,
            reject,
          });
        });
      }

      // If we are offline and it's a GET request, reject immediately to let caller handle it (e.g. offline cache fallback)
      if (isOffline && isGetRequest) {
        const parsedError = parseError(error);
        const finalError = new Error(parsedError.userMessage || 'Unable to connect to the server. Please check your internet connection.');
        (finalError as any).parsedError = parsedError;
        (finalError as any).userMessage = parsedError.userMessage || 'Unable to connect to the server. Please check your internet connection.';
        (finalError as any).code = parsedError.code;
        return Promise.reject(finalError);
      }

      // Transient network issue retry logic (if online)
      const maxRetries = 2;
      const currentRetryCount = originalRequest._retryCount || 0;

      if (currentRetryCount < maxRetries) {
        originalRequest._retryCount = currentRetryCount + 1;
        // Exponential backoff: 1s, 2s
        const delay = Math.pow(2, originalRequest._retryCount - 1) * 1000;
        logger.debug(`Transient network error, retrying in ${delay}ms (attempt ${originalRequest._retryCount}/${maxRetries})`);
        
        await new Promise(resolve => setTimeout(resolve, delay));
        return api(originalRequest);
      } else {
        // Final attempt failed
        const parsedError = parseError(error);
        if (isTimeout) {
          try {
            const AlertService = require('./alertService').default;
            AlertService.showWarning('Network Timeout', 'Network timeout, please try again.');
          } catch (alertErr) {
            logger.error('Failed to show AlertService warning:', alertErr);
          }
          parsedError.userMessage = 'Network timeout, please try again.';
        }
        const finalError = new Error(parsedError.userMessage || 'Unable to connect to the server. Please check your internet connection.');
        (finalError as any).parsedError = parsedError;
        (finalError as any).userMessage = parsedError.userMessage || 'Unable to connect to the server. Please check your internet connection.';
        (finalError as any).code = parsedError.code;
        return Promise.reject(finalError);
      }
    }
    
    // Handle 401 for auth endpoints (after refresh attempt failed)
    if (
      error.response?.status === 401 &&
      error.config?.url &&
      (error.config.url.includes('/auth/me') || error.config.url.includes('/auth/refresh'))
    ) {
      // Token expired or invalid, clear storage
      // For web: Backend should clear httpOnly cookie, but also clear AsyncStorage
      // For mobile: Clear AsyncStorage
      await clearCachedAuthToken();
      await removeStoredUserData();
    }
    return Promise.reject(error);
  }
);

export default api;
