// Device-key passes. The private key is created on this device, cannot be exported,
// and signs a fresh QR every 15 s without the network. KMS signs a certificate that
// binds this device's public key to the user (see amplify/functions/shared/pass.ts).
import { get, set, del } from 'idb-keyval';
import { api } from './api';

export const WINDOW_MS = 15000;
const KEY_ID = 'pp-device-key';
const CERT_ID = 'pp-cert';

const b64u = (buf) =>
  btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function deviceKey() {
  let kp = await get(KEY_ID);
  if (!kp) {
    kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
    await set(KEY_ID, kp);
  }
  return kp;
}

async function devicePublicKey(kp) {
  return b64u(await crypto.subtle.exportKey('raw', kp.publicKey));
}

/** Get a valid certificate, refreshing it online when missing or close to expiry. */
export async function ensureCert({ force = false } = {}) {
  const kp = await deviceKey();
  const pub = await devicePublicKey(kp);
  let c = await get(CERT_ID);
  const stale = !c || c.pub !== pub || c.expiresAt - Date.now() < 86400_000;
  if ((force || stale) && navigator.onLine) {
    const r = await api('/pass/cert', { method: 'POST', body: { publicKey: pub } });
    c = { cert: r.cert, sig: r.sig, expiresAt: r.expiresAt, pub };
    await set(CERT_ID, c);
  }
  if (!c) throw new Error('You are offline and this device has no pass yet. Connect once to set it up.');
  return c;
}

export async function qrForWindow(c, w) {
  const kp = await deviceKey();
  const msg = new TextEncoder().encode(`${c.cert}.${w}`);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, kp.privateKey, msg);
  return `PP1.${c.cert}.${c.sig}.${w}.${b64u(sig)}`;
}

export const currentWindow = () => Math.floor(Date.now() / WINDOW_MS);

export async function resetDevice() {
  await del(KEY_ID);
  await del(CERT_ID);
}
