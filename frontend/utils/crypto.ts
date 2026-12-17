import { Platform } from 'react-native';

const SECRET_KEY = 'taatom_secure_profile_salt_key_2026';
const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=';

/**
 * Pure JS base64 encoder. Input must be a binary/latin1 string (bytes 0-255).
 */
function base64Encode(input: string): string {
  let output = '';
  let chr1, chr2, chr3, enc1, enc2, enc3, enc4;
  let i = 0;

  while (i < input.length) {
    chr1 = input.charCodeAt(i++);
    chr2 = input.charCodeAt(i++);
    chr3 = input.charCodeAt(i++);

    enc1 = chr1 >> 2;
    enc2 = ((chr1 & 3) << 4) | (chr2 >> 4);
    enc3 = isNaN(chr2) ? 64 : ((chr2 & 15) << 2) | (chr3 >> 6);
    enc4 = isNaN(chr3) ? 64 : chr3 & 63;

    output = output +
      CHARS.charAt(enc1) + CHARS.charAt(enc2) +
      CHARS.charAt(enc3) + CHARS.charAt(enc4);
  }

  return output;
}

/**
 * Pure JS base64 decoder. Returns a binary/latin1 string.
 */
function base64Decode(input: string): string {
  let output = '';
  let chr1, chr2, chr3;
  let enc1, enc2, enc3, enc4;
  let i = 0;

  const base64 = input.replace(/[^A-Za-z0-9+/=]/g, '');

  while (i < base64.length) {
    enc1 = CHARS.indexOf(base64.charAt(i++));
    enc2 = CHARS.indexOf(base64.charAt(i++));
    enc3 = CHARS.indexOf(base64.charAt(i++));
    enc4 = CHARS.indexOf(base64.charAt(i++));

    chr1 = (enc1 << 2) | (enc2 >> 4);
    chr2 = ((enc2 & 15) << 4) | (enc3 >> 2);
    chr3 = ((enc3 & 3) << 6) | enc4;

    output = output + String.fromCharCode(chr1);

    if (enc3 !== 64) {
      output = output + String.fromCharCode(chr2);
    }
    if (enc4 !== 64) {
      output = output + String.fromCharCode(chr3);
    }
  }

  return output;
}

function encodeBase64Payload(binary: string): string {
  if (Platform.OS === 'web' && typeof btoa === 'function') {
    try {
      return btoa(binary);
    } catch {
      return base64Encode(binary);
    }
  }
  return base64Encode(binary);
}

function decodeBase64Payload(ciphertext: string): string {
  if (Platform.OS === 'web' && typeof atob === 'function') {
    try {
      return atob(ciphertext);
    } catch {
      return base64Decode(ciphertext);
    }
  }
  return base64Decode(ciphertext);
}

/** UTF-8 bytes for a JS string, including surrogate pairs. */
function utf8Bytes(text: string): number[] {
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
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0x10000) {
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
  return bytes;
}

function utf8String(bytes: number[]): string | null {
  let out = '';
  for (let i = 0; i < bytes.length; ) {
    const b0 = bytes[i++];
    if (b0 < 0x80) {
      out += String.fromCharCode(b0);
      continue;
    }
    let code = 0;
    let extra = 0;
    if ((b0 & 0xe0) === 0xc0) {
      code = b0 & 0x1f;
      extra = 1;
    } else if ((b0 & 0xf0) === 0xe0) {
      code = b0 & 0x0f;
      extra = 2;
    } else if ((b0 & 0xf8) === 0xf0) {
      code = b0 & 0x07;
      extra = 3;
    } else {
      return null;
    }
    if (i + extra > bytes.length) return null;
    for (let j = 0; j < extra; j++) {
      const bn = bytes[i++];
      if ((bn & 0xc0) !== 0x80) return null;
      code = (code << 6) | (bn & 0x3f);
    }
    if (code > 0xffff) {
      code -= 0x10000;
      out += String.fromCharCode(0xd800 + (code >> 10), 0xdc00 + (code & 0x3ff));
    } else {
      out += String.fromCharCode(code);
    }
  }
  return out;
}

function xorBytes(bytes: number[]): number[] {
  const out = new Array<number>(bytes.length);
  for (let i = 0; i < bytes.length; i++) {
    out[i] = bytes[i] ^ SECRET_KEY.charCodeAt(i % SECRET_KEY.length);
  }
  return out;
}

function bytesToBinaryString(bytes: number[]): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function binaryStringToBytes(binary: string): number[] {
  const bytes = new Array<number>(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i) & 0xff;
  }
  return bytes;
}

function looksLikeJson(text: string): boolean {
  const trimmed = text.trim();
  return trimmed.startsWith('{') || trimmed.startsWith('[');
}

/**
 * Legacy XOR over UTF-16 code units. ASCII JSON round-trips, but any
 * character above U+00FF is corrupted, which made getUserFromStorage()
 * return null and sent Profile to the login screen.
 */
function decryptLegacy(ciphertext: string): string {
  const decoded = decodeBase64Payload(ciphertext);
  let result = '';
  for (let i = 0; i < decoded.length; i++) {
    const charCode = decoded.charCodeAt(i) ^ SECRET_KEY.charCodeAt(i % SECRET_KEY.length);
    result += String.fromCharCode(charCode);
  }
  return result;
}

function encryptUtf8(text: string): string {
  return encodeBase64Payload(bytesToBinaryString(xorBytes(utf8Bytes(text))));
}

function decryptUtf8(ciphertext: string): string | null {
  const decoded = decodeBase64Payload(ciphertext);
  return utf8String(xorBytes(binaryStringToBytes(decoded)));
}

/**
 * Encrypts a string using a simple, fast XOR cipher and base64 encoding.
 * UTF-8 so names/bios with non-Latin characters survive the round-trip.
 * ASCII payloads stay compatible with blobs written by the legacy cipher.
 */
export const encryptData = (text: string): string => {
  if (!text) return '';
  try {
    return encryptUtf8(text);
  } catch (error) {
    return text;
  }
};

/**
 * Decrypts a string using a simple, fast XOR cipher and base64 decoding.
 * Tries the UTF-8 cipher first, then the legacy UTF-16 cipher.
 */
export const decryptData = (ciphertext: string): string => {
  if (!ciphertext) return '';
  try {
    const modern = decryptUtf8(ciphertext);
    if (modern && looksLikeJson(modern)) {
      return modern;
    }
    const legacy = decryptLegacy(ciphertext);
    if (legacy && looksLikeJson(legacy)) {
      return legacy;
    }
    return modern || legacy || ciphertext;
  } catch (error) {
    try {
      return decryptLegacy(ciphertext);
    } catch {
      return ciphertext;
    }
  }
};
