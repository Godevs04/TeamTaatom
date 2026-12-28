const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const plain = (value) => JSON.parse(JSON.stringify(value));

function createEnv(platform = 'ios') {
  const local = new Map();
  const secure = new Map();
  const calls = [];
  const state = { secureFailures: 0, apiError: null, responses: {} };

  const asyncStorage = {
    getItem: async (key) => (local.has(key) ? local.get(key) : null),
    setItem: async (key, value) => { local.set(key, String(value)); },
    removeItem: async (key) => { local.delete(key); },
  };
  const secureStore = {
    getItemAsync: async (key) => (secure.has(key) ? secure.get(key) : null),
    setItemAsync: async (key, value) => {
      if (state.secureFailures > 0) {
        state.secureFailures--;
        throw new Error('Secure storage unavailable');
      }
      secure.set(key, value);
    },
    deleteItemAsync: async (key) => { secure.delete(key); },
  };

  class AESEncryptionKey {
    constructor(bytes) { this.value = Buffer.from(bytes); }
    static async generate() { return new AESEncryptionKey(crypto.randomBytes(32)); }
    static async import(value, encoding) { return new AESEncryptionKey(Buffer.from(value, encoding)); }
    async encoded(encoding) { return this.value.toString(encoding); }
  }
  class AESSealedData {
    constructor(buffer) { this.buffer = buffer; }
    static fromCombined(value) { return new AESSealedData(Buffer.from(value, 'base64')); }
    async combined(encoding) { return this.buffer.toString(encoding); }
  }
  const expoCrypto = {
    AESEncryptionKey,
    AESSealedData,
    AESKeySize: { AES256: 256 },
    async aesEncryptAsync(data, key) {
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv('aes-256-gcm', key.value, iv);
      const encrypted = Buffer.concat([cipher.update(Buffer.from(data)), cipher.final()]);
      return new AESSealedData(Buffer.concat([iv, encrypted, cipher.getAuthTag()]));
    },
    async aesDecryptAsync(sealed, key) {
      const b = sealed.buffer;
      const decipher = crypto.createDecipheriv('aes-256-gcm', key.value, b.subarray(0, 12));
      decipher.setAuthTag(b.subarray(b.length - 16));
      return new Uint8Array(Buffer.concat([decipher.update(b.subarray(12, b.length - 16)), decipher.final()]));
    },
  };

  const api = {};
  for (const method of ['get', 'post', 'put', 'delete', 'patch']) {
    api[method] = async (url, ...args) => {
      calls.push({ method, url, args });
      if (state.apiError) {
        const error = state.apiError;
        if (state.failOnce) state.apiError = null;
        throw error;
      }
      const response = state.responses[`${method} ${url}`];
      return { data: response !== undefined ? response : { success: true } };
    };
  }

  class TestFormData {
    constructor() { this.entriesList = []; }
    append(key, value) { this.entriesList.push([key, value]); }
  }

  const logger = { debug() {}, info() {}, warn() {}, error() {} };
  const mocks = {
    'react-native': { Platform: { OS: platform } },
    '@react-native-async-storage/async-storage': { __esModule: true, default: asyncStorage },
    'expo-secure-store': secureStore,
    'expo-crypto': expoCrypto,
    'services/api': { __esModule: true, default: api },
    'utils/logger': { __esModule: true, default: logger },
    'utils/errorCodes': {
      parseError: (error) => ({ userMessage: error?.message || 'Request failed' }),
    },
    'utils/rateLimitHandler': {
      isRateLimitError: (error) => error?.status === 429,
      handleRateLimitError: () => ({ message: 'Too many requests' }),
    },
    'utils/config': { getApiUrl: () => 'https://example.test' },
    'utils/clientRequestId': { newClientRequestId: () => 'request-1' },
    'utils/loginLocation': {},
    'services/googleAuth': { signOutGoogle: async () => {} },
  };

  const cache = new Map();
  function resolve(base) {
    for (const suffix of ['', '.ts', '.tsx', '.js', '/index.ts']) {
      const candidate = base + suffix;
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
    }
    throw new Error(`Cannot resolve ${base}`);
  }

  function load(file) {
    const filename = resolve(path.resolve(root, file));
    const relative = path.relative(root, filename).replace(/\.(ts|tsx|js)$/, '');
    if (mocks[relative]) return mocks[relative];
    if (cache.has(filename)) return cache.get(filename).exports;

    const source = fs.readFileSync(filename, 'utf8');
    const output = ts.transpileModule(source, {
      fileName: filename,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        esModuleInterop: true,
        jsx: ts.JsxEmit.React,
      },
    }).outputText;
    const module = { exports: {} };
    cache.set(filename, module);

    function localRequire(name) {
      if (mocks[name]) return mocks[name];
      if (name.startsWith('.')) {
        return load(path.resolve(path.dirname(filename), name));
      }
      throw new Error(`Unexpected dependency ${name} in ${relative}`);
    }
    const context = {
      module,
      exports: module.exports,
      require: localRequire,
      console,
      process,
      setTimeout,
      clearTimeout,
      Uint8Array,
      FormData: TestFormData,
      __DEV__: false,
    };
    vm.runInNewContext(output, context, { filename });
    return module.exports;
  }

  mocks['utils/loginLocation'] = { getLoginLocationHint: async () => null };
  return { local, secure, calls, state, load, reload: () => cache.clear() };
}

const user = { _id: 'user-1', fullName: 'Traveler தமிழ் 🌍', email: 'traveler@example.test' };

test('login stores the token securely and encrypts the cached user', async () => {
  const env = createEnv();
  env.state.responses['post /api/v1/auth/signin'] = { token: 'test-token', user };
  const auth = env.load('services/auth');

  const result = await auth.signIn({ email: user.email, password: 'password', loginLocation: { city: 'Chennai' } });
  assert.equal(result.user._id, user._id);
  assert.equal(env.secure.get('authToken'), 'test-token');
  assert.equal(env.local.has('authToken'), false);

  const stored = env.local.get('userData');
  assert.ok(stored.startsWith('aesgcm:v1:'));
  assert.equal(stored.includes(user.email), false);
  assert.deepEqual(plain(await auth.getUserFromStorage()), user);

  env.reload();
  assert.deepEqual(plain(await env.load('services/auth').getUserFromStorage()), user);
});

test('failed login does not create a session', async () => {
  const env = createEnv();
  env.state.apiError = new Error('Invalid credentials');
  const auth = env.load('services/auth');
  await assert.rejects(
    auth.signIn({ email: user.email, password: 'wrong', loginLocation: { city: 'Chennai' } }),
    /Invalid credentials/
  );
  assert.equal(env.local.has('userData'), false);
  assert.equal(env.secure.has('authToken'), false);
});

test('existing encrypted and plaintext user data migrate without losing the session', async () => {
  for (const legacy of [true, false]) {
    const env = createEnv('android');
    const old = env.load('utils/crypto');
    env.local.set('userData', legacy ? old.encryptData(JSON.stringify(user)) : JSON.stringify(user));
    const auth = env.load('services/auth');
    assert.deepEqual(plain(await auth.getUserFromStorage()), user);
    await env.load('utils/secureUserStorage').waitForUserStorage();
    assert.ok(env.local.get('userData').startsWith('aesgcm:v1:'));
    assert.deepEqual(plain(await auth.getUserFromStorage()), user);
  }
});

test('sign out removes the session and is ordered after pending saves', async () => {
  const env = createEnv();
  const auth = env.load('services/auth');
  await env.load('utils/authTokenCache').setCachedAuthToken('test-token');
  const saving = auth.saveUserToStorage(user);
  const signingOut = auth.signOut();
  await Promise.all([saving, signingOut]);
  assert.equal(await auth.getUserFromStorage(), null);
  assert.equal(env.secure.has('authToken'), false);
});

test('tampered encrypted user data is rejected', async () => {
  const env = createEnv();
  const auth = env.load('services/auth');
  await auth.saveUserToStorage(user);
  const prefix = 'aesgcm:v1:';
  const data = Buffer.from(env.local.get('userData').slice(prefix.length), 'base64');
  data[data.length - 1] ^= 1;
  env.local.set('userData', prefix + data.toString('base64'));
  assert.equal(await auth.getUserFromStorage(), null);
});

test('secure storage failure preserves the existing fallback behavior', async () => {
  const env = createEnv('android');
  env.state.secureFailures = 1;
  const auth = env.load('services/auth');
  await auth.saveUserToStorage(user);
  assert.deepEqual(plain(await auth.getUserFromStorage()), user);
  await env.load('utils/secureUserStorage').waitForUserStorage();

  const tokens = env.load('utils/authTokenCache');
  env.state.secureFailures = 1;
  await tokens.setCachedAuthToken('retried-token');
  assert.equal(env.secure.get('authToken'), 'retried-token');
  assert.equal(env.local.has('authToken'), false);

  env.state.secureFailures = 2;
  await tokens.setCachedAuthToken('fallback-token');
  assert.equal(env.local.get('authToken'), 'fallback-token');
});

test('web user storage keeps its existing format', async () => {
  const env = createEnv('web');
  const auth = env.load('services/auth');
  await auth.saveUserToStorage(user);
  assert.equal(env.local.get('userData'), env.load('utils/crypto').encryptData(JSON.stringify(user)));
  assert.deepEqual(plain(await auth.getUserFromStorage()), user);
});

test('feed loads pages, refreshes, retries rate limits, and reports errors', async () => {
  const env = createEnv();
  const posts = env.load('services/posts');
  const page = { posts: [{ _id: 'post-1' }], pagination: { hasNextPage: true } };
  env.state.responses['get /api/v1/posts?page=1&limit=20&feed=recents'] = page;
  assert.deepEqual(plain(await posts.getPosts()), page);

  await posts.getPosts(2, 10, 'friends', true);
  assert.equal(env.calls.at(-1).url, '/api/v1/posts?page=2&limit=10&feed=friends&refresh=1');

  env.state.apiError = Object.assign(new Error('Limited'), { status: 429 });
  env.state.failOnce = true;
  assert.deepEqual(plain(await posts.getPosts()), page);

  env.state.apiError = new Error('Network unavailable');
  env.state.failOnce = false;
  await assert.rejects(posts.getPosts(), /Network unavailable/);
});

test('posting sends media, caption, and location, and reports upload errors', async () => {
  const env = createEnv();
  const posts = env.load('services/posts');
  const image = { uri: 'file:///photo.jpg', type: 'image/jpeg', name: 'photo.jpg' };
  env.state.responses['post /api/v1/posts'] = { message: 'Created', post: { _id: 'post-1' } };

  const result = await posts.createPost({ images: [image], caption: 'Trip', latitude: 0, longitude: 80.2 });
  assert.equal(result.post._id, 'post-1');
  const form = new Map(env.calls.at(-1).args[0].entriesList);
  assert.deepEqual(plain(form.get('images')), image);
  assert.equal(form.get('caption'), 'Trip');
  assert.equal(form.get('latitude'), '0');
  assert.equal(form.get('clientRequestId'), 'request-1');

  env.state.responses['post /api/v1/posts/post-1/like'] = { isLiked: true, likesCount: 1 };
  assert.equal((await posts.toggleLike('post-1')).isLiked, true);

  env.state.apiError = new Error('Upload failed');
  await assert.rejects(posts.createPost({ images: [image], caption: 'Trip' }), /Upload failed/);
});

test('notifications load, mark as read, and open the correct content', async () => {
  const env = createEnv();
  const notifications = env.load('services/notifications');
  env.state.responses['get /api/v1/notifications?page=1&limit=20'] = { notifications: [{ _id: 'n1' }] };
  assert.equal((await notifications.getNotifications()).notifications.length, 1);

  const like = await notifications.handleNotificationClick({ _id: 'n1', type: 'like', postId: 'p1' });
  assert.equal(like.navigationPath, '/post/p1');
  assert.equal(env.calls.at(-1).url, '/api/v1/notifications/n1/read');

  const comment = await notifications.handleNotificationClick({
    _id: 'n2', type: 'comment', postId: 'v1', postType: 'long_video',
  });
  assert.equal(comment.navigationPath, '/watch/v1?comments=1');

  const short = await notifications.handleNotificationClick({
    _id: 'n3', type: 'like', postId: 's1', postType: 'short',
  });
  assert.equal(short.navigationPath, '/(tabs)/shorts?shortId=s1');

  const deleted = await notifications.handleNotificationClick({ _id: 'n4', type: 'like' });
  assert.equal(deleted.shouldNavigate, false);
  assert.equal(deleted.contentUnavailable, true);

  await notifications.markAllNotificationsAsRead();
  assert.equal(env.calls.at(-1).url, '/api/v1/notifications/read-all');
});

test('haptic feedback calls the native module and ignores rejected feedback', async () => {
  // The haptics module is checked through the same loader with a mocked native package.
  const filename = path.join(root, 'utils/hapticFeedback.ts');
  const output = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const calls = [];
  const haptics = {
    ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy' },
    NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
    impactAsync: async (type) => { calls.push(type); },
    notificationAsync: async (type) => { calls.push(type); throw new Error('Unavailable'); },
  };
  const module = { exports: {} };
  vm.runInNewContext(output, {
    module,
    exports: module.exports,
    process,
    require: (name) => {
      if (name === 'react-native') return { Platform: { OS: 'ios' } };
      if (name === 'expo-haptics') return haptics;
      if (name === './logger') return { __esModule: true, default: { debug() {} } };
      throw new Error(name);
    },
  });
  module.exports.triggerLikeHaptic(false);
  module.exports.triggerLikeHaptic(true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(calls, ['light', 'success']);
});
