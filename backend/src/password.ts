import argon2 from 'argon2';
import { scryptSync, timingSafeEqual } from 'node:crypto';

/**
 * Parámetros explícitos de Argon2id (OWASP):
 * - Memoria: 64 MiB (65536 KiB)
 * - Iteraciones (timeCost): 3
 * - Paralelismo: 1
 */
export const ARGON2_PARAMS = {
  type: argon2.argon2id,
  memoryCost: 65_536,
  timeCost: 3,
  parallelism: 1,
} as const;

export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, ARGON2_PARAMS);
}

function verifyLegacyScrypt(password: string, encoded: string): boolean {
  const [algorithm, salt, hash, extra] = encoded.split('$');
  if (
    algorithm !== 'scrypt' ||
    !/^[a-f0-9]{32}$/i.test(salt ?? '') ||
    !/^[a-f0-9]{128}$/i.test(hash ?? '') ||
    extra !== undefined
  ) {
    return false;
  }
  const expected = Buffer.from(hash, 'hex');
  const actual = scryptSync(password, salt, 64);
  return timingSafeEqual(actual, expected);
}

export async function verifyPassword(
  password: string,
  encoded: string,
): Promise<{ valid: boolean; needsRehash: boolean }> {
  if (encoded.startsWith('scrypt$')) {
    const valid = verifyLegacyScrypt(password, encoded);
    return { valid, needsRehash: valid };
  }
  if (!encoded.startsWith('$argon2id$')) {
    return { valid: false, needsRehash: false };
  }
  try {
    const valid = await argon2.verify(encoded, password);
    if (!valid) return { valid: false, needsRehash: false };
    const needsRehash = argon2.needsRehash(encoded, ARGON2_PARAMS);
    return { valid: true, needsRehash };
  } catch {
    return { valid: false, needsRehash: false };
  }
}
