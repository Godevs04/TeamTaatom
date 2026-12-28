import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { encryptData } from './crypto';

export const SECURE_USER_PREFIX = 'aesgcm:v1:';
const KEY_NAME = 'taatom_user_data_aes_key_v1';

type AesModule = typeof import('expo-crypto');
type AesKey = InstanceType<AesModule['AESEncryptionKey']>;

let keyPromise: Promise<AesKey> | null = null;
let queue: Promise<unknown> = Promise.resolve();
let pending = 0;

function loadAes(): AesModule {
  // Lazy loading keeps older native builds working if the AES module is absent.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('expo-crypto');
}

function enqueue<T>(operation: () => Promise<T>): Promise<T> {
  pending++;
  const result = queue.then(operation, operation);
  queue = result
    .catch(() => undefined)
    .finally(() => {
      pending--;
    });
  return result;
}

export async function waitForUserStorage(): Promise<void> {
  while (pending > 0) {
    await queue;
  }
}

function utf8Encode(text: string): Uint8Array {
  const bytes: number[] = [];
  for (let i = 0; i < text.length; i++) {
    let code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
        i++;
      }
    }
    if (code < 0x80) bytes.push(code);
    else if (code < 0x800) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    else if (code < 0x10000) {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    }
  }
  return new Uint8Array(bytes);
}

function utf8Decode(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; ) {
    const b0 = bytes[i++];
    let code: number;
    if (b0 < 0x80) code = b0;
    else if (b0 < 0xe0) code = ((b0 & 0x1f) << 6) | (bytes[i++] & 0x3f);
    else if (b0 < 0xf0) {
      code = ((b0 & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6);
      code |= bytes[i++] & 0x3f;
    } else {
      code = ((b0 & 0x07) << 18) | ((bytes[i++] & 0x3f) << 12);
      code |= (bytes[i++] & 0x3f) << 6;
      code |= bytes[i++] & 0x3f;
    }
    out += String.fromCodePoint(code);
  }
  return out;
}

async function getKey(create: boolean): Promise<AesKey> {
  if (keyPromise) return keyPromise;
  const promise = (async () => {
    const aes = loadAes();
    const stored = await SecureStore.getItemAsync(KEY_NAME);
    if (stored) return aes.AESEncryptionKey.import(stored, 'hex');
    if (!create) throw new Error('User data encryption key is unavailable');

    const key = await aes.AESEncryptionKey.generate(aes.AESKeySize.AES256);
    const encoded = await key.encoded('hex');
    await SecureStore.setItemAsync(KEY_NAME, encoded);
    return key;
  })();
  keyPromise = promise;
  try {
    return await promise;
  } catch (error) {
    if (keyPromise === promise) keyPromise = null;
    throw error;
  }
}

async function encodeUser(serialized: string, allowFallback: boolean): Promise<string> {
  try {
    const aes = loadAes();
    const key = await getKey(true);
    const sealed = await aes.aesEncryptAsync(utf8Encode(serialized), key);
    return SECURE_USER_PREFIX + (await sealed.combined('base64'));
  } catch (error) {
    // Preserve the existing session behavior on devices where secure storage fails.
    if (allowFallback) return encryptData(serialized);
    throw error;
  }
}

export function isSecureUserData(raw: string): boolean {
  return raw.startsWith(SECURE_USER_PREFIX);
}

export async function decryptSecureUserData(raw: string): Promise<string> {
  const aes = loadAes();
  const key = await getKey(false);
  const sealed = aes.AESSealedData.fromCombined(raw.slice(SECURE_USER_PREFIX.length));
  const bytes = await aes.aesDecryptAsync(sealed, key);
  return utf8Decode(bytes);
}

export async function writeStoredUserData(serialized: string): Promise<void> {
  if (Platform.OS === 'web') {
    await AsyncStorage.setItem('userData', encryptData(serialized));
    return;
  }
  await enqueue(async () => {
    const encrypted = await encodeUser(serialized, true);
    await AsyncStorage.setItem('userData', encrypted);
  });
}

export async function removeStoredUserData(): Promise<void> {
  if (Platform.OS === 'web') {
    await AsyncStorage.removeItem('userData');
    return;
  }
  await enqueue(() => AsyncStorage.removeItem('userData'));
}

export function migrateStoredUserData(raw: string, serialized: string): Promise<void> {
  if (Platform.OS === 'web') return Promise.resolve();
  return enqueue(async () => {
    // Do not overwrite a newer save or restore data removed by signing out.
    const current = await AsyncStorage.getItem('userData');
    if (current !== raw) return;
    const encrypted = await encodeUser(serialized, false);
    await AsyncStorage.setItem('userData', encrypted);
  });
}

export async function readRawStoredUserData(): Promise<string | null> {
  await waitForUserStorage();
  return AsyncStorage.getItem('userData');
}
