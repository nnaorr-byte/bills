// The lock. The data is encrypted with a random key, and that key is kept only in wrapped form:
// once by the code, and once more by Face ID when it is on. Neither the code nor the key is ever stored.
// Everything sits in one object, so that saving it is one step that either happens or does not.

const ROUNDS = 600_000; // PBKDF2 with SHA-256; makes guessing a code slow
export const MIN_CODE = 6;

const bytes = (length) => crypto.getRandomValues(new Uint8Array(length));
const encode = (data) => btoa(Array.from(new Uint8Array(data), (b) => String.fromCharCode(b)).join(''));
const decode = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const utf8 = (text) => new TextEncoder().encode(text);

export const canLock = () => Boolean(globalThis.crypto?.subtle);

const aes = (raw) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
async function encrypt(key, data) {
  const iv = bytes(12);
  return { iv: encode(iv), data: encode(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data)) };
}
/** Throws when the key is not the right one, or when the content was changed. */
const decrypt = async (key, { iv, data }) => new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: decode(iv) }, key, decode(data)));

async function keyFromCode(code, { salt, rounds }) {
  const base = await crypto.subtle.importKey('raw', utf8(code.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  return aes(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: decode(salt), iterations: rounds }, base, 256));
}
async function keyFromFace(secret) {
  const base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return aes(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: utf8('fixed-bills') }, base, 256));
}

export const newKey = () => bytes(32);
export const importKey = aes;
export const seal = (key, content) => encrypt(key, utf8(JSON.stringify(content)));
export const unseal = async (key, sealed) => JSON.parse(new TextDecoder().decode(await decrypt(key, sealed)));

export async function wrapWithCode(raw, code) {
  const how = { salt: encode(bytes(16)), rounds: ROUNDS };
  return { ...how, ...await encrypt(await keyFromCode(code, how), raw) };
}
/** The raw key, or null when the code is wrong. */
export async function openWithCode(vault, code) {
  const key = await keyFromCode(code, vault.code);
  return decrypt(key, vault.code).catch(() => null);
}

// ---------- Face ID: a passkey of this device that gives out a secret after the face was recognised ----------

export const canUseFace = async () => {
  try {
    return Boolean(await globalThis.PublicKeyCredential?.isUserVerifyingPlatformAuthenticatorAvailable());
  } catch { return false; }
};

const TIMEOUT = 60_000;
async function askFace({ id, salt }) {
  const answer = await navigator.credentials.get({ publicKey: {
    challenge: bytes(32), timeout: TIMEOUT, userVerification: 'required',
    allowCredentials: [{ type: 'public-key', id: decode(id), transports: ['internal'] }],
    extensions: { prf: { eval: { first: decode(salt) } } },
  } });
  return answer.getClientExtensionResults().prf?.results?.first ?? null;
}

/**
 * Makes the passkey. `again` runs when the phone wants a second look before it gives the secret,
 * and has to wait for a tap. Resolves to null when this phone cannot give one.
 */
export async function wrapWithFace(raw, again) {
  const how = { salt: encode(bytes(32)) };
  const passkey = await navigator.credentials.create({ publicKey: {
    challenge: bytes(32), timeout: TIMEOUT, attestation: 'none',
    rp: { name: 'תשלומים קבועים' },
    user: { id: bytes(16), name: 'תשלומים קבועים', displayName: 'תשלומים קבועים' },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'preferred', userVerification: 'required' },
    extensions: { prf: { eval: { first: decode(how.salt) } } },
  } });
  how.id = encode(passkey.rawId);
  const { prf } = passkey.getClientExtensionResults();
  if (!prf?.enabled && !prf?.results) return null;
  const secret = prf.results?.first ?? (await again() ? await askFace(how) : null);
  return secret && { ...how, ...await encrypt(await keyFromFace(secret), raw) };
}

/** The raw key. Throws when the face was not recognised or the question was dismissed. */
export async function openWithFace(vault) {
  const secret = await askFace(vault.face);
  if (!secret) throw new Error('no secret');
  return decrypt(await keyFromFace(secret), vault.face);
}
