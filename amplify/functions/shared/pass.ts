// Pass format (QR text):  PP1.<certB64>.<certSig>.<window>.<deviceSig>
//   certB64   = base64url(JSON {u: userId, n: name, r: role, k: device public key (raw P-256, b64url), e: expiry ms})
//   certSig   = KMS ECDSA_SHA_256 signature over the ASCII bytes of certB64 (raw r||s, b64url)
//   window    = floor(epochMs / 15000)
//   deviceSig = device key ECDSA P-256 / SHA-256 signature over `${certB64}.${window}` (raw r||s, b64url)
import { createPublicKey, verify, type KeyObject } from 'node:crypto';
import { KMSClient, GetPublicKeyCommand, SignCommand } from '@aws-sdk/client-kms';
import { PASS_KEY_ID } from './db';

export const WINDOW_MS = 15_000;
export const currentWindow = (now = Date.now()) => Math.floor(now / WINDOW_MS);

const kms = new KMSClient({});
let cachedSpki: Buffer | undefined;

export async function passPublicKeySpki(): Promise<Buffer> {
  if (!cachedSpki) {
    const r = await kms.send(new GetPublicKeyCommand({ KeyId: PASS_KEY_ID }));
    cachedSpki = Buffer.from(r.PublicKey!);
  }
  return cachedSpki;
}

export const b64u = (b: Buffer | Uint8Array) => Buffer.from(b).toString('base64url');
export const fromB64u = (s: string) => Buffer.from(s, 'base64url');

/** KMS returns DER (SEQUENCE{INTEGER r, INTEGER s}); WebCrypto needs raw 64-byte r||s. */
export function derToRaw(der: Uint8Array): Buffer {
  const d = Buffer.from(der);
  let i = 2;
  if (d[1] & 0x80) i = 2 + (d[1] & 0x7f);
  const readInt = () => {
    if (d[i] !== 0x02) throw new Error('bad DER');
    const len = d[i + 1];
    let v = d.subarray(i + 2, i + 2 + len);
    i += 2 + len;
    while (v.length > 32 && v[0] === 0) v = v.subarray(1);
    return Buffer.concat([Buffer.alloc(32 - v.length), v]);
  };
  const r = readInt();
  const s = readInt();
  return Buffer.concat([r, s]);
}

export interface CertBody {
  u: string;
  n: string;
  r: string;
  k: string;
  e: number;
}

export async function issueCert(body: CertBody): Promise<{ cert: string; sig: string }> {
  const cert = b64u(Buffer.from(JSON.stringify(body)));
  const r = await kms.send(
    new SignCommand({
      KeyId: PASS_KEY_ID,
      Message: Buffer.from(cert, 'ascii'),
      MessageType: 'RAW',
      SigningAlgorithm: 'ECDSA_SHA_256',
    }),
  );
  return { cert, sig: b64u(derToRaw(r.Signature!)) };
}

function deviceKey(rawB64u: string): KeyObject {
  const raw = fromB64u(rawB64u);
  if (raw.length !== 65 || raw[0] !== 4) throw new Error('bad device key');
  return createPublicKey({
    key: { kty: 'EC', crv: 'P-256', x: b64u(raw.subarray(1, 33)), y: b64u(raw.subarray(33)) },
    format: 'jwk',
  });
}

export type PassCheck =
  | { ok: true; cert: CertBody; window: number }
  | { ok: false; reason: string; cert?: CertBody };

export async function verifyPass(qr: string, now = Date.now()): Promise<PassCheck> {
  const parts = String(qr || '').trim().split('.');
  if (parts.length !== 5 || parts[0] !== 'PP1') return { ok: false, reason: 'Not a Pakka Pass QR' };
  const [, certB64, certSig, windowStr, devSig] = parts;
  const spki = await passPublicKeySpki();
  let cert: CertBody;
  try {
    const okCert = verify(
      'sha256',
      Buffer.from(certB64, 'ascii'),
      { key: spki, format: 'der', type: 'spki', dsaEncoding: 'ieee-p1363' },
      fromB64u(certSig),
    );
    if (!okCert) return { ok: false, reason: 'Forged pass (bad signature)' };
    cert = JSON.parse(fromB64u(certB64).toString('utf8'));
  } catch {
    return { ok: false, reason: 'Invalid pass' };
  }
  if (cert.e < now) return { ok: false, reason: 'Pass certificate expired, open the app online', cert };
  const w = Number(windowStr);
  if (!Number.isInteger(w) || Math.abs(w - currentWindow(now)) > 1)
    return { ok: false, reason: 'QR expired (older than 30 s)', cert };
  try {
    const okDev = verify(
      'sha256',
      Buffer.from(`${certB64}.${w}`, 'ascii'),
      { key: deviceKey(cert.k), dsaEncoding: 'ieee-p1363' },
      fromB64u(devSig),
    );
    if (!okDev) return { ok: false, reason: 'QR not signed by the registered device', cert };
  } catch {
    return { ok: false, reason: 'Invalid device signature', cert };
  }
  return { ok: true, cert, window: w };
}
