import * as MediaLibrary from 'expo-media-library/legacy';
import { Platform } from 'react-native';

import { AppError } from '../api/errors';
import { sanitizeFilename } from '../security/sanitizeFilename';
import { saveAudioToDocuments } from './files';

/** Resuelve la URI reproducible de un asset de la galería. */
async function assetUri(asset) {
  try {
    const info = await MediaLibrary.getAssetInfoAsync(asset);
    return info?.localUri || info?.uri || asset.uri || null;
  } catch {
    return asset.uri || null;
  }
}

/**
 * Guarda un archivo local en la galería, dentro de un álbum propio (se crea si no existe).
 * Con un álbum existente se crea el asset directamente dentro de él (en Android 11+ mover entre
 * álbumes exige confirmación del usuario cada vez, por eso se evita. En Android se separan los
 * tipos de medio porque una carpeta de Music no puede contener videos.
 * @returns {{ assetId: string, uri: string|null }}
 */
export async function saveToAlbum(fileUri, albumName) {
  const baseName = sanitizeFilename(albumName, { fallback: 'SaveClip', maxLength: 40 });
  const extension = fileUri.split(/[?#]/, 1)[0].split('.').pop()?.toLowerCase() ?? '';
  const mediaType = ['mp3', 'm4a', 'aac', 'wav', 'ogg'].includes(extension)
    ? MediaLibrary.MediaType.audio
    : ['jpg', 'jpeg', 'png', 'webp'].includes(extension)
      ? MediaLibrary.MediaType.photo
      : MediaLibrary.MediaType.video;
  const category =
    mediaType === MediaLibrary.MediaType.audio
      ? 'Audio'
      : mediaType === MediaLibrary.MediaType.photo
        ? 'Images'
        : 'Videos';
  const suffix = ` - ${category}`;
  const name =
    Platform.OS === 'android'
      ? `${sanitizeFilename(baseName, { fallback: 'SaveClip', maxLength: 40 - suffix.length })}${suffix}`
      : baseName;
  try {
    let album: MediaLibrary.Album | null = await MediaLibrary.getAlbumAsync(name);
    let asset: MediaLibrary.Asset | null = null;
    if (album) {
      asset = await MediaLibrary.createAssetAsync(fileUri, album).catch(() => null);
    } else {
      album = await MediaLibrary.createAlbumAsync(name, undefined, true, fileUri).catch(() => null);
      if (album) {
        const page = await MediaLibrary.getAssetsAsync({
          album,
          first: 1,
          sortBy: [[MediaLibrary.SortBy.creationTime, false]],
          mediaType: [mediaType],
        }).catch(() => null);
        asset = page?.assets?.[0] ?? null;
      }
    }
    if (!asset) {
      asset = await MediaLibrary.createAssetAsync(fileUri).catch(() => null);
    }
    if (!asset) throw new AppError('UNKNOWN');
    return { assetId: asset.id, uri: await assetUri(asset) };
  } catch (error) {
    if (error instanceof AppError) throw error;
    const message = error && typeof error === 'object' && 'message' in error ? error.message : error;
    if (/permission/i.test(String(message))) throw new AppError('PERMISSION_DENIED', undefined, { cause: error });
    throw error;
  }
}

export function saveDownloadedMedia(fileUri, albumName, entry) {
  if (entry.mediaType === 'audio' && Platform.OS === 'ios') {
    return saveAudioToDocuments(fileUri, entry.id, entry.title, entry.mime);
  }
  return saveToAlbum(fileUri, albumName);
}

/** ¿Sigue existiendo el archivo en la galería? (requiere permiso de lectura) */
export async function assetExists(assetId) {
  if (!assetId) return false;
  try {
    return Boolean(await MediaLibrary.getAssetInfoAsync(assetId));
  } catch {
    return false;
  }
}

export async function getAssetPlayableUri(assetId) {
  try {
    const info = await MediaLibrary.getAssetInfoAsync(assetId);
    return info?.localUri ?? info?.uri ?? null;
  } catch {
    return null;
  }
}

export async function deleteFromGallery(assetId) {
  try {
    return await MediaLibrary.deleteAssetsAsync([assetId]);
  } catch {
    return false;
  }
}
