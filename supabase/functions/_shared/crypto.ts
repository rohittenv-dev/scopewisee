const ENCRYPTION_ENVELOPE_PREFIX = 'v1';
const AES_GCM_IV_BYTES = 12;
const REQUIRED_AES_256_KEY_BYTES = 32;
const STRICT_BASE64_REGEX =
  /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

function getCrypto(): Crypto {
  const cryptoImpl = globalThis.crypto;
  if (!cryptoImpl || !cryptoImpl.subtle) {
    throw new Error('Web Crypto API is unavailable in this runtime.');
  }
  return cryptoImpl;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function base64ToBytes(value: string): Uint8Array {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length % 4 !== 0 || !STRICT_BASE64_REGEX.test(trimmed)) {
    throw new Error('Encryption key must be valid Base64.');
  }
  let binary: string;
  try {
    binary = atob(trimmed);
  } catch {
    throw new Error('Encryption key must be valid Base64.');
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function toBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

/**
 * Decodes INTEGRATION_TOKEN_ENCRYPTION_KEY from Base64 and strictly requires
 * exactly 32 decoded bytes (256 bits) for AES-256-GCM.
 * Never logs or includes key bytes in thrown error messages.
 */
export async function importAes256GcmKey(base64Key: string): Promise<CryptoKey> {
  if (typeof base64Key !== 'string' || base64Key.trim().length === 0) {
    throw new Error(
      'Missing INTEGRATION_TOKEN_ENCRYPTION_KEY secret (expected Base64-encoded 32-byte key).'
    );
  }

  let keyBytes: Uint8Array;
  try {
    keyBytes = base64ToBytes(base64Key);
  } catch {
    throw new Error(
      'Invalid INTEGRATION_TOKEN_ENCRYPTION_KEY: expected valid Base64 encoding.'
    );
  }

  if (keyBytes.length !== REQUIRED_AES_256_KEY_BYTES) {
    throw new Error(
      `Invalid INTEGRATION_TOKEN_ENCRYPTION_KEY length: expected ${REQUIRED_AES_256_KEY_BYTES} decoded bytes for AES-256-GCM, received ${keyBytes.length} bytes.`
    );
  }

  const cryptoImpl = getCrypto();
  const normalizedKeyBuffer = new Uint8Array(keyBytes).buffer;
  return cryptoImpl.subtle.importKey(
    'raw',
    normalizedKeyBuffer,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptToken(
  plaintext: string,
  key: CryptoKey
): Promise<string> {
  if (typeof plaintext !== 'string' || plaintext.length === 0) {
    throw new Error('Cannot encrypt an empty token.');
  }

  const cryptoImpl = getCrypto();
  const iv = cryptoImpl.getRandomValues(new Uint8Array(AES_GCM_IV_BYTES));
  const encoded = new TextEncoder().encode(plaintext);

  const cipherBuffer = await cryptoImpl.subtle.encrypt(
    { name: 'AES-GCM', iv: new Uint8Array(iv) },
    key,
    encoded
  );

  const cipherBytes = new Uint8Array(cipherBuffer);
  return `${ENCRYPTION_ENVELOPE_PREFIX}:${bytesToBase64(iv)}:${bytesToBase64(cipherBytes)}`;
}

export async function decryptToken(
  envelope: string,
  key: CryptoKey
): Promise<string> {
  if (typeof envelope !== 'string' || !envelope.trim()) {
    throw new Error('Encrypted token payload is missing.');
  }

  const parts = envelope.split(':');
  if (parts.length !== 3 || parts[0] !== ENCRYPTION_ENVELOPE_PREFIX) {
    throw new Error('Unsupported encrypted token format.');
  }

  let iv: Uint8Array;
  let cipherBytes: Uint8Array;
  try {
    iv = base64ToBytes(parts[1]);
    cipherBytes = base64ToBytes(parts[2]);
  } catch {
    throw new Error('Malformed encrypted token payload.');
  }

  if (iv.length !== AES_GCM_IV_BYTES || cipherBytes.length < 16) {
    throw new Error('Malformed encrypted token payload.');
  }

  const cryptoImpl = getCrypto();
  try {
    const plainBuffer = await cryptoImpl.subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(iv) },
      key,
      new Uint8Array(cipherBytes)
    );
    return new TextDecoder().decode(plainBuffer);
  } catch {
    throw new Error('Failed to decrypt stored OAuth token.');
  }
}

export function generateOAuthState(): string {
  const bytes = getCrypto().getRandomValues(new Uint8Array(32));
  return toBase64Url(bytes);
}

export function generatePkceCodeVerifier(): string {
  const bytes = getCrypto().getRandomValues(new Uint8Array(48));
  return toBase64Url(bytes);
}

export async function deriveS256CodeChallenge(
  codeVerifier: string
): Promise<string> {
  if (
    typeof codeVerifier !== 'string' ||
    codeVerifier.length < 43 ||
    codeVerifier.length > 128
  ) {
    throw new Error('PKCE code_verifier length must be between 43 and 128 characters.');
  }
  const digest = await getCrypto().subtle.digest(
    'SHA-256',
    new TextEncoder().encode(codeVerifier)
  );
  return toBase64Url(new Uint8Array(digest));
}

export async function verifyPkceCodeChallenge(
  codeVerifier: string,
  expectedChallenge: string
): Promise<boolean> {
  if (!expectedChallenge || typeof expectedChallenge !== 'string') {
    return false;
  }
  try {
    const computed = await deriveS256CodeChallenge(codeVerifier);
    if (computed.length !== expectedChallenge.length) {
      return false;
    }
    let mismatch = 0;
    for (let i = 0; i < computed.length; i += 1) {
      mismatch |= computed.charCodeAt(i) ^ expectedChallenge.charCodeAt(i);
    }
    return mismatch === 0;
  } catch {
    return false;
  }
}
