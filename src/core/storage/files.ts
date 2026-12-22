import * as FileSystem from 'expo-file-system/legacy';

import { buildFileName } from '../security/sanitizeFilename';

/**
 * Archivos temporales de descarga. Se usa documentDirectory (no cache) porque el sistema puede
 * borrar la caché mientras una descarga está pausada.
 */
export const TMP_DIR = `${FileSystem.documentDirectory}saveclip-tmp/`;
const AUDIO_DIR = `${FileSystem.documentDirectory}saveclip-audio/`;
const MEDIA_DIR = `${FileSystem.documentDirectory}saveclip-media/`;

export async function ensureTmpDir() {
  await FileSystem.makeDirectoryAsync(TMP_DIR, { intermediates: true }).catch(() => {});
}

export async function fileSize(uri) {
  const info = await FileSystem.getInfoAsync(uri);
  return info.exists ? info.size ?? 0 : 0;
}

export async function fileExists(uri) {
  if (!uri) return false;
  const info = await FileSystem.getInfoAsync(uri);
  return info.exists;
}

export async function saveAudioToDocuments(fileUri, id, title, mime) {
  await FileSystem.makeDirectoryAsync(AUDIO_DIR, { intermediates: true });
  const destination = `${AUDIO_DIR}${buildFileName(id, title, mime)}`;
  await FileSystem.copyAsync({ from: fileUri, to: destination });
  return { assetId: null, uri: destination };
}

export async function saveMediaToDocuments(fileUri, id, title, mime) {
  await FileSystem.makeDirectoryAsync(MEDIA_DIR, { intermediates: true });
  const destination = `${MEDIA_DIR}${buildFileName(id, title, mime)}`;
  await FileSystem.copyAsync({ from: fileUri, to: destination });
  return { assetId: null, uri: destination };
}

export async function deleteQuiet(uri) {
  if (!uri) return;
  await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
}

export async function deleteFile(uri) {
  await FileSystem.deleteAsync(uri);
}

export const freeSpace = () => FileSystem.getFreeDiskStorageAsync();

/** Borra los temporales (descargas incompletas). Devuelve los bytes liberados. */
export async function clearTmp() {
  const info = await FileSystem.getInfoAsync(TMP_DIR);
  const bytes = info.exists ? info.size ?? 0 : 0;
  await deleteQuiet(TMP_DIR);
  await ensureTmpDir();
  return bytes;
}
