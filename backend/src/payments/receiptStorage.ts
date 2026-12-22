import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

import { ApiError } from '../errors.ts';

export interface ReceiptStorage {
  put(buffer: Buffer, ext: 'jpg' | 'png' | 'webp', mime: string): Promise<string>;
  getSignedUrl(key: string, ttlSeconds?: number): Promise<string>;
  readSigned?(key: string, exp: string, sig: string): Promise<{ buffer: Buffer; mime: string }>;
}

/**
 * Almacenamiento privado local (desarrollo / pruebas) con URLs firmadas HMAC de corta duración.
 */
export class LocalPrivateReceiptStorage implements ReceiptStorage {
  private readonly dir: string;
  private readonly secret: string;
  private readonly publicUrl: string;

  constructor({
    dir = join(tmpdir(), 'saveclip-receipts'),
    secret,
    publicUrl,
  }: {
    dir?: string;
    secret: string;
    publicUrl: string;
  }) {
    this.dir = dir;
    this.secret = secret;
    this.publicUrl = publicUrl.replace(/\/+$/, '');
  }

  private sign(key: string, exp: number): string {
    return createHmac('sha256', this.secret).update(`${key}:${exp}`).digest('hex');
  }

  async put(buffer: Buffer, ext: 'jpg' | 'png' | 'webp'): Promise<string> {
    await mkdir(this.dir, { recursive: true });
    const key = `${randomUUID()}.${ext}`;
    await writeFile(join(this.dir, key), buffer);
    return key;
  }

  async getSignedUrl(key: string, ttlSeconds = 300): Promise<string> {
    const safeKey = basename(key);
    const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
    const sig = this.sign(safeKey, exp);
    return `${this.publicUrl}/v1/payments/receipts/${encodeURIComponent(safeKey)}?exp=${exp}&sig=${sig}`;
  }

  async readSigned(key: string, expRaw: string, sig: string): Promise<{ buffer: Buffer; mime: string }> {
    const safeKey = basename(key);
    const exp = Number(expRaw);
    if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) {
      throw new ApiError('INVALID_TOKEN');
    }
    const expected = this.sign(safeKey, exp);
    if (
      sig.length !== expected.length ||
      !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))
    ) {
      throw new ApiError('INVALID_TOKEN');
    }
    try {
      const buffer = await readFile(join(this.dir, safeKey));
      const mime = safeKey.endsWith('.png')
        ? 'image/png'
        : safeKey.endsWith('.webp')
          ? 'image/webp'
          : 'image/jpeg';
      return { buffer, mime };
    } catch {
      throw new ApiError('NOT_AVAILABLE');
    }
  }
}

/**
 * Almacenamiento privado en Supabase Storage (bucket privado + URLs firmadas).
 */
export class SupabaseReceiptStorage implements ReceiptStorage {
  private readonly url: string;
  private readonly serviceKey: string;
  private readonly bucket: string;

  constructor({ url, serviceKey, bucket }: { url: string; serviceKey: string; bucket: string }) {
    this.url = url.replace(/\/+$/, '');
    this.serviceKey = serviceKey;
    this.bucket = bucket;
  }

  async put(buffer: Buffer, ext: 'jpg' | 'png' | 'webp', mime: string): Promise<string> {
    const key = `${randomUUID()}.${ext}`;
    const res = await fetch(`${this.url}/storage/v1/object/${this.bucket}/${key}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.serviceKey}`,
        'Content-Type': mime,
        'x-upsert': 'false',
      },
      body: new Uint8Array(buffer),
    });
    if (!res.ok) throw new ApiError('RESOLVER_DOWN', 'No se pudo guardar el comprobante.');
    return key;
  }

  async getSignedUrl(key: string, ttlSeconds = 300): Promise<string> {
    const res = await fetch(`${this.url}/storage/v1/object/sign/${this.bucket}/${basename(key)}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.serviceKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ expiresIn: ttlSeconds }),
    });
    if (!res.ok) throw new ApiError('RESOLVER_DOWN', 'No se pudo firmar la URL del comprobante.');
    const data = (await res.json()) as { signedURL?: string };
    if (!data.signedURL) throw new ApiError('RESOLVER_DOWN');
    return `${this.url}/storage/v1${data.signedURL}`;
  }
}

export function createReceiptStorage(env: NodeJS.ProcessEnv, secret: string, publicUrl: string): ReceiptStorage {
  if (env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY && env.SUPABASE_RECEIPTS_BUCKET) {
    return new SupabaseReceiptStorage({
      url: env.SUPABASE_URL,
      serviceKey: env.SUPABASE_SERVICE_ROLE_KEY,
      bucket: env.SUPABASE_RECEIPTS_BUCKET,
    });
  }
  return new LocalPrivateReceiptStorage({ secret, publicUrl });
}
