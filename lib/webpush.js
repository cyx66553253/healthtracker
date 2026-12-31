// Web Push with nothing but node:crypto: VAPID (RFC 8292) and aes128gcm
// payload encryption (RFC 8291 / RFC 8188). Works with Apple's push service
// for iOS 16.4+ Home Screen web apps, and with the other browsers' services.

import { createECDH, createCipheriv, createPrivateKey, hkdfSync, randomBytes, sign } from 'node:crypto';

const b64u = {
  enc: (buf) => Buffer.from(buf).toString('base64url'),
  dec: (str) => Buffer.from(String(str), 'base64url'),
};

const RECORD_SIZE = 4096;

export function generateVapidKeys() {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  const d = ecdh.getPrivateKey();
  const padded = Buffer.concat([Buffer.alloc(32 - d.length), d]);
  return { publicKey: b64u.enc(ecdh.getPublicKey()), privateKey: b64u.enc(padded) };
}

// "vapid t=<ES256 JWT>, k=<public key>" for one push service origin.
export function vapidAuthorization(endpoint, { publicKey, privateKey, subject }) {
  const pub = b64u.dec(publicKey);
  if (pub.length !== 65 || pub[0] !== 4) throw new Error('VAPID public key must be an uncompressed P-256 point');
  const key = createPrivateKey({
    format: 'jwk',
    key: { kty: 'EC', crv: 'P-256', d: privateKey, x: b64u.enc(pub.subarray(1, 33)), y: b64u.enc(pub.subarray(33, 65)) },
  });
  const header = b64u.enc(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const claims = b64u.enc(
    JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject }),
  );
  const signature = sign('sha256', Buffer.from(`${header}.${claims}`), { key, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${header}.${claims}.${b64u.enc(signature)}, k=${publicKey}`;
}

// Encrypts one message for a subscription's keys (a single aes128gcm record).
export function encryptPayload(plaintext, { p256dh, auth }, { salt = randomBytes(16), ecdh } = {}) {
  const uaPublic = b64u.dec(p256dh);
  const authSecret = b64u.dec(auth);
  const sender = ecdh ?? createECDH('prime256v1');
  if (!ecdh) sender.generateKeys();
  const asPublic = sender.getPublicKey();
  const shared = sender.computeSecret(uaPublic);

  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]);
  const ikm = Buffer.from(hkdfSync('sha256', shared, authSecret, keyInfo, 32));
  const cek = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));

  const cipher = createCipheriv('aes-128-gcm', cek, nonce);
  const padded = Buffer.concat([Buffer.from(plaintext), Buffer.from([2])]); // 0x02: last record
  const body = Buffer.concat([cipher.update(padded), cipher.final(), cipher.getAuthTag()]);

  const header = Buffer.alloc(21);
  salt.copy(header, 0);
  header.writeUInt32BE(RECORD_SIZE, 16);
  header.writeUInt8(asPublic.length, 20);
  return Buffer.concat([header, asPublic, body]);
}

export function vapidFromEnv() {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) return null;
  // Apple wants a mailto: or https: subject; the site itself is a fine contact
  const subject = process.env.VAPID_SUBJECT || 'https://healthtracker-khaki-seven.vercel.app';
  return { publicKey, privateKey, subject };
}

// Sends one notification. Returns { ok, gone, status } — gone means the
// subscription no longer exists and should be forgotten.
export async function sendPush(subscription, message, vapid, { ttl = 4 * 3600, topic, urgency = 'normal' } = {}) {
  const body = encryptPayload(JSON.stringify(message), subscription.keys);
  const headers = {
    Authorization: vapidAuthorization(subscription.endpoint, vapid),
    'Content-Encoding': 'aes128gcm',
    'Content-Type': 'application/octet-stream',
    TTL: String(ttl),
    Urgency: urgency,
  };
  if (topic) headers.Topic = topic;
  const res = await fetch(subscription.endpoint, { method: 'POST', headers, body, signal: AbortSignal.timeout(10_000) });
  const ok = res.status >= 200 && res.status < 300;
  const detail = ok ? '' : (await res.text().catch(() => '')).slice(0, 200);
  return { ok, gone: res.status === 404 || res.status === 410, status: res.status, detail };
}

// Only real push services are accepted as endpoints.
const PUSH_HOSTS = /(^|\.)(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/;
export function isPushEndpoint(endpoint) {
  try {
    const url = new URL(endpoint);
    return url.protocol === 'https:' && PUSH_HOSTS.test(url.hostname);
  } catch {
    return false;
  }
}
