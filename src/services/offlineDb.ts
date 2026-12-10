import { DownloadRecord, MediaItem } from '../types/media';
import { audioBackupName, backupFolderAudio } from './folderBackup';

type NativeFolder = {
  isAvailable(): boolean;
  hasAccess(): boolean;
  requestAccess(): Promise<{success:boolean}>;
  getAccessUri(): string;
  stat(path:string): {ok:boolean;size?:number};
  writeBytes(path:string, data:string, offset:number, mode:'truncate'|'patch'): {ok:boolean;bytesWritten?:number};
  writeText(path:string, data:string): boolean;
};
export function nativeFolder(): NativeFolder | undefined {
  const fs = (window as unknown as {WebToApkFS?:NativeFolder}).WebToApkFS;
  return fs?.isAvailable() ? fs : undefined;
}
export async function backupNativeAudio(item:MediaItem, blob:Blob): Promise<boolean> {
  const fs = nativeFolder();
  if (!fs?.hasAccess()) return false;
  if (!blob.size) throw new Error('Boş ses dosyası yedeklenemez.');
  const canonical = await audioBackupName(item);
  const existing = fs.stat(canonical);
  const existingMeta = fs.stat(canonical+'.json');
  // The SAF bridge cannot read the old audio for a byte comparison. Leave
  // matching legacy pairs untouched, and write a separate pair on conflict.
  if (existing.ok && existing.size === blob.size && existingMeta.ok && existingMeta.size) return true;
  const dot = canonical.lastIndexOf('.');
  const name = existing.ok || existingMeta.ok
    ? canonical.slice(0,dot)+'-'+crypto.randomUUID()+canonical.slice(dot)
    : canonical;
  {
    for(let offset=0;offset<blob.size;offset+=512*1024) {
      const bytes = new Uint8Array(await blob.slice(offset,offset+512*1024).arrayBuffer());
      let binary='';
      for(let i=0;i<bytes.length;i+=8192) binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
      const result=fs.writeBytes(name,btoa(binary),offset,offset===0?'truncate':'patch');
      if(!result.ok || result.bytesWritten!==bytes.length) throw new Error('Telefon dosyası yazılamadı.');
      await new Promise(resolve=>setTimeout(resolve,0));
    }
  }
  if(fs.stat(name).size!==blob.size) throw new Error('Telefon dosyası doğrulanamadı.');
  if(!fs.writeText(name+'.json',JSON.stringify({item,name,sizeBytes:blob.size}))) throw new Error('Arşiv bilgisi yazılamadı.');
  return true;
}

const DB_NAME = 'AutoMusicProArchiveDB';
const DB_VERSION = 2;
const STORE_AUDIO = 'audio_archive';
const STORE_SETTINGS = 'archive_settings';

interface StoredAudioEntry {
  contentId: string;
  item: MediaItem;
  blob: Blob;
  sizeBytes: number;
  savedAt: number;
  mimeType: string;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_AUDIO)) {
        db.createObjectStore(STORE_AUDIO, { keyPath: 'contentId' });
      }
      if (!db.objectStoreNames.contains(STORE_SETTINGS)) db.createObjectStore(STORE_SETTINGS);
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => reject(request.error ?? new Error('Arşiv veritabanı açılamadı.'));
  });
}

export async function hasOfflineAudio(contentId: string): Promise<boolean> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_AUDIO, 'readonly');
    tx.oncomplete = () => db.close();
    tx.onabort = () => { db.close(); reject(tx.error); };
    const store = tx.objectStore(STORE_AUDIO);
    const req = store.getKey(contentId);
    req.onsuccess = () => resolve(req.result !== undefined);
    req.onerror = () => reject(req.error);
  });
}

export async function getOfflineAudioBlob(contentId: string): Promise<Blob | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_AUDIO, 'readonly');
    tx.oncomplete = () => db.close();
    tx.onabort = () => { db.close(); reject(tx.error); };
    const store = tx.objectStore(STORE_AUDIO);
    const req = store.get(contentId);
    req.onsuccess = () => {
      const entry = req.result as StoredAudioEntry | undefined;
      resolve(entry ? entry.blob : null);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function setBackupFolder(folder: FileSystemDirectoryHandle): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_SETTINGS, 'readwrite');
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onabort = () => {
      db.close();
      reject(tx.error);
    };
    tx.objectStore(STORE_SETTINGS).put(folder, 'backup-folder');
  });
}

export async function getBackupFolder(): Promise<FileSystemDirectoryHandle | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_SETTINGS, 'readonly');
    const request = tx.objectStore(STORE_SETTINGS).get('backup-folder');
    tx.oncomplete = () => {
      db.close();
      resolve(request.result);
    };
    tx.onabort = () => {
      db.close();
      reject(tx.error);
    };
  });
}

export async function saveOfflineAudio(item: MediaItem, blob: Blob, restoring = false): Promise<boolean> {
  if (blob.size === 0) throw new Error('Boş ses dosyası arşivlenemez.');
  const db = await openDb();
  const entry: StoredAudioEntry = {
    contentId: item.contentId,
    item,
    blob,
    sizeBytes: blob.size,
    savedAt: Date.now(),
    mimeType: blob.type || 'audio/mpeg',
  };
  return new Promise<boolean>((resolve, reject) => {
    const tx = db.transaction(STORE_AUDIO, 'readwrite');
    const store = tx.objectStore(STORE_AUDIO);
    let written = true;
    tx.oncomplete = () => {
      db.close();
      resolve(written);
    };
    tx.onabort = () => {
      db.close();
      reject(tx.error ?? new Error('Arşive yazılamadı.'));
    };
    if (restoring) {
      const existing = store.getKey(item.contentId);
      existing.onsuccess = () => {
        written = existing.result === undefined;
        if (written) store.add(entry);
      };
    } else {
      store.put(entry);
    }
  });
}

async function saveToConnectedFolder(item: MediaItem, blob: Blob): Promise<boolean> {
  if (nativeFolder()?.hasAccess()) return backupNativeAudio(item, blob);
  const folder = await getBackupFolder();
  if (!folder) return false;
  await backupFolderAudio(folder, item, blob);
  return true;
}

export async function saveDownloadedAudio(item: MediaItem, blob: Blob): Promise<{
  archived: boolean;
  folder: 'saved' | 'failed' | 'unlinked';
}> {
  if (!blob.size) throw new Error('Boş ses dosyası kaydedilemez.');

  const [archive, device] = await Promise.allSettled([
    saveOfflineAudio(item, blob),
    saveToConnectedFolder(item, blob),
  ]);
  if (device.status === 'rejected') {
    window.dispatchEvent(new CustomEvent('amp-folder-backup-failed'));
  }

  return {
    archived: archive.status === 'fulfilled' && archive.value,
    folder: device.status === 'rejected' ? 'failed' : device.value ? 'saved' : 'unlinked',
  };
}

export async function listOfflineRecords(): Promise<DownloadRecord[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_AUDIO, 'readonly');
    tx.oncomplete = () => db.close();
    tx.onabort = () => { db.close(); reject(tx.error); };
    const store = tx.objectStore(STORE_AUDIO);
    const records: DownloadRecord[] = [];
    const req = store.openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) { resolve(records.sort((a,b) => b.savedAt - a.savedAt)); return; }
      const e = cursor.value as StoredAudioEntry;
      records.push({contentId:e.contentId,item:e.item,sizeBytes:e.sizeBytes,savedAt:e.savedAt,mimeType:e.mimeType});
      cursor.continue();
    };
    req.onerror = () => reject(req.error);
  });
}

export async function deleteOfflineAudio(contentId: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_AUDIO, 'readwrite');
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onabort = () => {
      db.close();
      reject(tx.error ?? new Error('Arşiv değişikliği kaydedilemedi.'));
    };
    tx.objectStore(STORE_AUDIO).delete(contentId);
  });
}

export async function clearAllOfflineAudio(): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_AUDIO, 'readwrite');
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onabort = () => {
      db.close();
      reject(tx.error ?? new Error('Arşiv değişikliği kaydedilemedi.'));
    };
    tx.objectStore(STORE_AUDIO).clear();
  });
}

export interface DeviceStorageEstimate {
  archiveUsedBytes: number;
  deviceQuotaBytes: number | null;
  deviceUsageBytes: number | null;
  estimatedFreeGb: number | null;
  isBelowTwoGbThreshold: boolean;
}

export async function getStorageEstimate(records: DownloadRecord[], minFreeSpaceGb = 2): Promise<DeviceStorageEstimate> {
  const archiveUsedBytes = records.reduce((sum, r) => sum + r.sizeBytes, 0);
  if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.estimate === 'function') {
    try {
      const est = await navigator.storage.estimate();
      const quota = typeof est.quota === 'number' ? est.quota : null;
      const usage = typeof est.usage === 'number' ? est.usage : null;
      if (quota !== null && usage !== null) {
        const freeBytes = Math.max(0, quota - usage);
        const estimatedFreeGb = freeBytes / (1024 ** 3);
        return {
          archiveUsedBytes,
          deviceQuotaBytes: quota,
          deviceUsageBytes: usage,
          estimatedFreeGb,
          isBelowTwoGbThreshold: estimatedFreeGb < minFreeSpaceGb,
        };
      }
    } catch {
      // Fallback safely when browser restricts StorageManager API
    }
  }
  return {
    archiveUsedBytes,
    deviceQuotaBytes: null,
    deviceUsageBytes: null,
    estimatedFreeGb: null,
    isBelowTwoGbThreshold: false,
  };
}

export function formatBytesGb(bytes: number): string {
  const gb = bytes / (1024 ** 3);
  if (gb >= 0.1) {
    return `${gb.toFixed(2)} GB`;
  }
  const mb = bytes / (1024 ** 2);
  if (mb >= 0.1) {
    return `${mb.toFixed(1)} MB (${gb.toFixed(3)} GB)`;
  }
  const kb = bytes / 1024;
  return `${Math.max(1, Math.round(kb))} KB`;
}
