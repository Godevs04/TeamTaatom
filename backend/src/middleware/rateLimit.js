const rateLimit = require('express-rate-limit');
const RedisStore = require('rate-limit-redis').default;
const { redisClient, reportRedisError } = require('../utils/cache');

// Local Expo/web remounts + Fast Refresh can burn through the production
// general budget in minutes. Skip global IP limiting outside production
// (still keep endpoint-specific money/auth limiters unless explicitly disabled).
const RATE_LIMIT_DISABLED =
  process.env.RATE_LIMIT_DISABLED === 'true' ||
  process.env.NODE_ENV === 'development' ||
  process.env.NODE_ENV === 'test';

const skipWhenDisabled = () => RATE_LIMIT_DISABLED;

// Custom resilient store that delegates to RedisStore if Redis is ready,
// and falls back to express-rate-limit's built-in MemoryStore otherwise.
class ResilientRedisStore {
  constructor(prefix) {
    this.prefix = prefix;
    this.redisStore = null;
    this.memoryStore = new rateLimit.MemoryStore();
    this.options = null;
  }

  init(options) {
    this.options = options;
    if (typeof this.memoryStore.init === 'function') {
      this.memoryStore.init(options);
    }
    if (this.redisStore && typeof this.redisStore.init === 'function') {
      this.redisStore.init(options);
    }
  }

  getRedisStore() {
    if (redisClient && redisClient.status === 'ready') {
      if (!this.redisStore) {
        try {
          this.redisStore = new RedisStore({
            sendCommand: (...args) => {
              if (redisClient && redisClient.status === 'ready') {
                return redisClient.call(...args);
              }
              return Promise.reject(new Error('Redis is not connected'));
            },
            prefix: `rl:${this.prefix}:`,
          });
          if (this.options && typeof this.redisStore.init === 'function') {
            this.redisStore.init(this.options);
          }
        } catch (err) {
          reportRedisError({ module: `rate-limit:${this.prefix}`, operation: 'init' }, err);
          return null;
        }
      }
      return this.redisStore;
    }
    return null;
  }

  async get(key) {
    const store = this.getRedisStore();
    if (store) {
      try {
        return await store.get(key);
      } catch (err) {
        reportRedisError({ module: `rate-limit:${this.prefix}`, operation: 'get', level: 'warning', extra: { fallback: 'memory' } }, err);
      }
    }
    if (typeof this.memoryStore.get === 'function') {
      return await this.memoryStore.get(key);
    }
  }

  async increment(key) {
    const store = this.getRedisStore();
    if (store) {
      try {
        return await store.increment(key);
      } catch (err) {
        reportRedisError({ module: `rate-limit:${this.prefix}`, operation: 'increment', level: 'warning', extra: { fallback: 'memory' } }, err);
      }
    }
    return await this.memoryStore.increment(key);
  }

  async decrement(key) {
    const store = this.getRedisStore();
    if (store) {
      try {
        return await store.decrement(key);
      } catch (err) {
        reportRedisError({ module: `rate-limit:${this.prefix}`, operation: 'decrement', level: 'warning', extra: { fallback: 'memory' } }, err);
      }
    }
    return await this.memoryStore.decrement(key);
  }

  async resetKey(key) {
    const store = this.getRedisStore();
    if (store) {
      try {
        return await store.resetKey(key);
      } catch (err) {
        reportRedisError({ module: `rate-limit:${this.prefix}`, operation: 'resetKey', level: 'warning', extra: { fallback: 'memory' } }, err);
      }
    }
    return await this.memoryStore.resetKey(key);
  }
}

// Custom key generator for user-based rate limiting
const userKeyGenerator = (req) => {
  return req.user?.id || req.user?._id || req.ip;
};

// Custom key generator for IP-based rate limiting
const ipKeyGenerator = (req) => {
  return req.ip || req.connection?.remoteAddress || 'unknown';
};

/**
 * HLS playlist / segment fetches (GET /api/v1/shorts?hls=master|segment) are
 * read-only media requests issued by the video player — one short is ~5-20 of
 * them when segments are proxied for browsers — so they must not consume the
 * general API budget or players start failing with 429s mid-scroll.
 */
const isHlsMediaRequest = (req) =>
  req.method === 'GET' &&
  req.path.replace(/\/+$/, '') === '/api/v1/shorts' &&
  (req.query?.hls === 'master' || req.query?.hls === 'segment');

// General rate limiter
const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 1000, // 1000 requests per 15 minutes
  skip: (req) => RATE_LIMIT_DISABLED || isHlsMediaRequest(req),
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many requests',
    message: 'Too many requests from this IP, please try again later.',
  },
  keyGenerator: ipKeyGenerator,
  store: new ResilientRedisStore('general'),
});

// Strict rate limiter for sensitive endpoints
const strictLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5, // 5 requests per 15 minutes
  skip: skipWhenDisabled,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many requests',
    message: 'Too many requests. Please wait 15 minutes before trying again.',
  },
  keyGenerator: ipKeyGenerator,
  skipSuccessfulRequests: false,
  store: new ResilientRedisStore('strict'),
});

// User-based rate limiter (for authenticated users)
const createUserLimiter = (maxRequests = 100, windowMs = 15 * 60 * 1000) => {
  return rateLimit({
    windowMs,
    max: maxRequests,
    skip: skipWhenDisabled,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: 'Too many requests',
      message: 'You have exceeded your rate limit. Please try again later.',
    },
    keyGenerator: userKeyGenerator,
    skipSuccessfulRequests: false,
    store: new ResilientRedisStore(`user:${maxRequests}:${windowMs}`),
  });
};

// IP-based rate limiter
const createIPLimiter = (maxRequests = 100, windowMs = 15 * 60 * 1000) => {
  return rateLimit({
    windowMs,
    max: maxRequests,
    skip: skipWhenDisabled,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: 'Too many requests',
      message: 'Too many requests from this IP, please try again later.',
    },
    keyGenerator: ipKeyGenerator,
    skipSuccessfulRequests: false,
    store: new ResilientRedisStore(`ip:${maxRequests}:${windowMs}`),
  });
};

// Endpoint-specific limiters
const endpointLimiters = {
  // Auth endpoints
  signup: rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 15,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: 'Too many requests',
      message: 'Too many signup attempts. Please wait a few minutes and try again.',
    },
    keyGenerator: ipKeyGenerator,
    skipSuccessfulRequests: false,
    store: new ResilientRedisStore('signup'),
  }),
  signin: createIPLimiter(10, 15 * 60 * 1000), // 10 signins per 15 minutes per IP
  otp: rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 8,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: 'Too many requests',
      message: 'Too many OTP resend attempts. Please wait a few minutes and try again.',
    },
    keyGenerator: ipKeyGenerator,
    skipSuccessfulRequests: false,
    store: new ResilientRedisStore('otp-resend'),
  }),
  otpVerify: rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: 'Too many requests',
      message: 'Too many OTP attempts. Please wait a few minutes and try again.',
    },
    keyGenerator: ipKeyGenerator,
    skipSuccessfulRequests: true,
    store: new ResilientRedisStore('otp-verify'),
  }),
  passwordReset: strictLimiter, // 5 password resets per 15 minutes per IP
  
  // Post endpoints
  createPost: createUserLimiter(20, 60 * 60 * 1000), // 20 posts per hour per user
  likePost: createUserLimiter(100, 15 * 60 * 1000), // 100 likes per 15 minutes per user
  commentPost: createUserLimiter(50, 15 * 60 * 1000), // 50 comments per 15 minutes per user
  
  // Profile endpoints
  updateProfile: createUserLimiter(10, 60 * 60 * 1000), // 10 updates per hour per user
  followUser: createUserLimiter(50, 15 * 60 * 1000), // 50 follows per 15 minutes per user
  
  // Chat endpoints
  sendMessage: createUserLimiter(100, 15 * 60 * 1000), // 100 messages per 15 minutes per user
  linkPreview: createUserLimiter(60, 60 * 1000), // 60 link previews per minute per user
  
  // Analytics endpoints
  trackEvents: createUserLimiter(100, 60 * 1000), // 100 events per minute per user
  
  // Search endpoints
  search: createIPLimiter(30, 60 * 1000), // 30 searches per minute per IP

  // Subscription / money-path endpoints — protect Cashfree from being spammed
  // and protect us from reckless retry storms by a buggy client.
  subscriptionWrite: createUserLimiter(10, 60 * 60 * 1000), // 10 subscribe/cancel per hour per user
  subscriptionRead: createUserLimiter(60, 60 * 1000),       // 60 status/payout-preview per minute per user

  // Journey high-frequency endpoint. The hook batches every ~10s, so 30/min
  // gives plenty of headroom for normal use while blocking flood from a
  // buggy retry loop or a malicious client.
  journeyLocation: createUserLimiter(30, 60 * 1000),
};

// Middleware to combine user and IP rate limiting
const combinedLimiter = (userLimit = 100, ipLimit = 50, windowMs = 15 * 60 * 1000) => {
  const userLimiter = createUserLimiter(userLimit, windowMs);
  const ipLimiter = createIPLimiter(ipLimit, windowMs);
  
  return (req, res, next) => {
    // Apply IP limiter first
    ipLimiter(req, res, (err) => {
      if (err) return next(err);
      
      // If authenticated, also apply user limiter
      if (req.user) {
        userLimiter(req, res, next);
      } else {
        next();
      }
    });
  };
};

module.exports = {
  generalLimiter,
  strictLimiter,
  createUserLimiter,
  createIPLimiter,
  endpointLimiters,
  combinedLimiter,
};

