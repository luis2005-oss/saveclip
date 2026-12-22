import sharp from 'sharp';

import { ApiError } from '../errors.ts';

export const MAX_RECEIPT_BYTES = 5 * 1024 * 1024; // 5 MB

export type DetectedImageType = 'jpeg' | 'png' | 'webp';

/**
 * Detecta el tipo real de la imagen por su firma binaria (magic bytes),
 * nunca por extensión ni por cabecera Content-Type.
 */
export function detectImageSignature(buffer: Buffer): DetectedImageType | null {
  if (buffer.length < 12) return null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpeg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'png';
  }
  // WEBP: "RIFF" .... "WEBP"
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

/**
 * Valida tamaño (<= 5 MB), firma binaria (JPEG/PNG/WEBP) y re-codifica con sharp
 * para eliminar EXIF y cualquier metadato potencialmente peligroso.
 */
export async function sanitizeReceiptImage(
  rawBuffer: Buffer,
): Promise<{ buffer: Buffer; ext: 'jpg' | 'png' | 'webp'; mime: string }> {
  if (rawBuffer.length === 0 || rawBuffer.length > MAX_RECEIPT_BYTES) {
    throw new ApiError('PAYLOAD_TOO_LARGE', 'El comprobante debe pesar como máximo 5 MB.');
  }

  const kind = detectImageSignature(rawBuffer);
  if (!kind) {
    throw new ApiError('INVALID_URL', 'El comprobante debe ser una imagen JPEG, PNG o WEBP válida.');
  }

  try {
    const pipeline = sharp(rawBuffer, { limitInputPixels: 25_000_000 }).rotate();
    if (kind === 'jpeg') {
      const buffer = await pipeline.jpeg({ quality: 86, mozjpeg: true }).toBuffer();
      return { buffer, ext: 'jpg', mime: 'image/jpeg' };
    }
    if (kind === 'png') {
      const buffer = await pipeline.png({ compressionLevel: 8 }).toBuffer();
      return { buffer, ext: 'png', mime: 'image/png' };
    }
    const buffer = await pipeline.webp({ quality: 85 }).toBuffer();
    return { buffer, ext: 'webp', mime: 'image/webp' };
  } catch {
    throw new ApiError('INVALID_URL', 'No se pudo procesar la imagen del comprobante.');
  }
}
