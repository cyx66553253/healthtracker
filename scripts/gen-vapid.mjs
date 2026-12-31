// Prints a fresh VAPID key pair and a cron secret for the weight-reminder push.
//   node scripts/gen-vapid.mjs
// Put VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and CRON_SECRET in Vercel → Settings →
// Environment Variables. Changing the keys later means every phone has to
// subscribe again (open 偏好设置 and tap 允许通知).
import { randomBytes } from 'node:crypto';
import { generateVapidKeys } from '../lib/webpush.js';

const { publicKey, privateKey } = generateVapidKeys();
console.log(`VAPID_PUBLIC_KEY=${publicKey}`);
console.log(`VAPID_PRIVATE_KEY=${privateKey}`);
console.log(`CRON_SECRET=${randomBytes(24).toString('base64url')}`);
