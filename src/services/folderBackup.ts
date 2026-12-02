import type { MediaItem } from '../types/media';

const extensionByFormat = { MP3: 'mp3', AAC: 'm4a', FLAC: 'flac', WAV: 'wav', OGG: 'ogg' };
const audioMimeTypes: Record<string, string> = {
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  flac: 'audio/flac',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
};

type DirectoryPicker = (options: { mode: 'readwrite'; id: string }) => Promise<FileSystemDirectoryHandle>;

export function directoryPicker(): DirectoryPicker | undefined {
  return (window as Window & { showDirectoryPicker?: DirectoryPicker }).showDirectoryPicker?.bind(window);
}

export async function chooseBackupFolder(): Promise<FileSystemDirectoryHandle> {
  const pick = directoryPicker();
  if (!pick) throw new Error('Bu tarayıcı klasöre yazmayı desteklemiyor.');
  return pick({ mode: 'readwrite', id: 'automusic-archive' });
}

export async function audioBackupName(item: MediaItem): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(item.contentId));
  const id = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  const title = `${item.artistName} - ${item.title}`.replace(/[^\p{L}\p{N} _-]/gu, '_').slice(0, 100);
  return `${title}-${id}.${extensionByFormat[item.format] ?? 'mp3'}`;
}

async function writeFile(folder: FileSystemDirectoryHandle, name: string, data: Blob | string): Promise<void> {
  const file = await folder.getFileHandle(name, { create: true });
  const writer = await file.createWritable();
  try {
    await writer.write(data);
    await writer.close();
  } catch (error) {
    await writer.abort().catch(() => {});
    throw error;
  }
}

export async function backupFolderAudio(folder: FileSystemDirectoryHandle, item: MediaItem, blob: Blob): Promise<void> {
  const name = await audioBackupName(item);
  await writeFile(folder, name, blob);
  await writeFile(folder, `${name}.json`, JSON.stringify({ name, item, sizeBytes: blob.size }));
}

export function isBackupMetadataFile(file: File): boolean {
  return /\.(mp3|m4a|aac|flac|wav|ogg)\.json$/i.test(file.name);
}

function isSafeMediaUrl(value: unknown): boolean {
  return typeof value === 'string' && (value === '' || /^https?:\/\//i.test(value) || /^\/[^/\\]/.test(value));
}

export async function readFolderBackup(
  metadata: File,
  filesByPath: Map<string, File>
): Promise<{ item: MediaItem; blob: Blob }> {
  if (metadata.size > 128 * 1024) throw new Error('Yedek bilgisi okunamadı.');
  const { name, item, sizeBytes } = JSON.parse(await metadata.text());
  const extension = String(name).split('.').at(-1)?.toLowerCase() ?? '';
  if (name !== metadata.name.slice(0, -5) || !Object.hasOwn(audioMimeTypes, extension) ||
      !item || item.downloadAllowed !== true || typeof item.durationSec !== 'number' ||
      !Object.hasOwn(extensionByFormat, item.format) || !isSafeMediaUrl(item.streamUrl) ||
      (item.coverUrl !== undefined && !isSafeMediaUrl(item.coverUrl)) ||
      !['contentId', 'title', 'artistId', 'artistName', 'album', 'categoryId', 'language', 'genre', 'sourceProvider', 'licenseName', 'motif']
        .every((field) => typeof item[field] === 'string')) {
    throw new Error('Geçersiz yedek kaydı.');
  }

  const audioPath = (metadata.webkitRelativePath || metadata.name).slice(0, -5);
  const file = filesByPath.get(audioPath);
  if (!file?.size || file.size !== sizeBytes) throw new Error('Yedek ses dosyası eksik veya yarım.');
  return { item, blob: file.slice(0, file.size, audioMimeTypes[extension]) };
}
