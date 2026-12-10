import type { MediaItem } from '../types/media';

const MIB = 1024 * 1024;
const MAX_ZIP_BYTES = 256 * MIB;
const MAX_MANIFEST_BYTES = 2 * MIB;
const MAX_FILES = 2000;
const decoder = new TextDecoder('utf-8', { fatal: true });
const audioName = /\.(mp3|m4a|aac|flac|wav|ogg)$/i;
const badName = /[/\\\x00-\x1f\x7f]/;
const stringFields = ['contentId', 'title', 'artistId', 'artistName', 'album', 'categoryId', 'language', 'genre', 'licenseName'] as const;
const optionalStrings = ['arabicTitle', 'year', 'reciterId'] as const;
const providers = ['mp3quran', 'everyayah', 'internet_archive', 'jamendo', 'audius', 'wikimedia', 'local_file'];
const formats = ['MP3', 'AAC', 'FLAC', 'OGG', 'WAV'];
const trackTypes = ['studio', 'live', 'remix', 'cover', 'karaoke'];
const motifs = ['nostalji', 'karadeniz', 'arapca', 'azerice', 'lazca', 'turkuler', 'arabesk', 'fantezi', 'turk_sanat', 'turk_pop', 'turk_rock', 'ozgun', 'ilahi', 'ezgi', 'nesid', 'zikirli_ilahiler', 'tasavvuf', 'kuran', 'custom'];

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Geçersiz kayıt.');
  return value as Record<string, unknown>;
}

function safeUrl(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 8192 || /[\\\s\x00-\x1f\x7f]/.test(value)) return false;
  if (!value || /^\/[^/]/.test(value)) return true;
  if (!/^https?:\/\//i.test(value)) return false;
  try { const url = new URL(value); return Boolean(url.hostname && !url.username && !url.password); }
  catch { return false; }
}

function validItem(value: unknown): MediaItem {
  const item = record(value);
  const out: Record<string, unknown> = { downloadAllowed: true };
  if (item.downloadAllowed !== true) throw new Error('İndirme izni yok.');
  for (const key of stringFields) {
    const entry = item[key];
    if (typeof entry !== 'string' || entry.length > 2048 || /[\x00-\x1f\x7f]/.test(entry) ||
        (['contentId', 'title', 'categoryId'].includes(key) && !entry.trim())) throw new Error('Geçersiz ses bilgisi.');
    out[key] = entry;
  }
  for (const key of optionalStrings) {
    const entry = item[key];
    if (typeof entry === 'string' && entry.length <= 1024 && !/[\x00-\x1f\x7f]/.test(entry)) out[key] = entry;
  }
  for (const [key, values] of [['sourceProvider', providers], ['format', formats], ['motif', motifs]] as const) {
    const entry = item[key];
    if (typeof entry !== 'string' || !values.includes(entry)) throw new Error('Desteklenmeyen ses bilgisi.');
    out[key] = entry;
  }
  if (typeof item.trackType === 'string' && trackTypes.includes(item.trackType)) out.trackType = item.trackType;
  if (typeof item.durationSec !== 'number' || !Number.isFinite(item.durationSec) || item.durationSec < 0) throw new Error('Geçersiz süre.');
  out.durationSec = item.durationSec;
  for (const key of ['bitrateKbps', 'surahNumber', 'ayahNumber']) {
    const entry = item[key];
    if (typeof entry === 'number' && Number.isSafeInteger(entry) && entry > 0 && entry <= 10000) out[key] = entry;
  }
  if (typeof item.isLocalFile === 'boolean') out.isLocalFile = item.isLocalFile;
  if (!safeUrl(item.streamUrl) || (item.coverUrl !== undefined && !safeUrl(item.coverUrl))) throw new Error('Geçersiz ses veya kapak adresi.');
  out.streamUrl = item.streamUrl;
  if (typeof item.coverUrl === 'string') out.coverUrl = item.coverUrl;
  return out as unknown as MediaItem;
}

type ZipEntry = { offset: number; size: number; crc: number; name: string; flags: number };
const view = async (blob: Blob) => new DataView(await blob.arrayBuffer());
const invalid = () => new Error('Geçersiz AutoMusicPro ZIP yedeği; dosya hasarlı veya desteklenmiyor.');

// App exports use STORE. Reject compression before touching entry data: no extraction bombs or paths on disk.
async function readStoredZip(file: Blob): Promise<{ entries: Map<string, ZipEntry>; directoryStart: number }> {
  if (file.size < 22 || file.size > MAX_ZIP_BYTES) throw new Error('ZIP boş veya 256 MiB sınırını aşıyor.');
  const base = Math.max(0, file.size - 65557);
  const tail = await view(file.slice(base));
  let end = tail.byteLength - 22;
  for (; end >= 0; end--) {
    if (tail.getUint32(end, true) === 0x06054b50 && end + 22 + tail.getUint16(end + 20, true) === tail.byteLength) break;
  }
  if (end < 0 || tail.getUint16(end + 4, true) || tail.getUint16(end + 6, true)) throw invalid();
  const count = tail.getUint16(end + 10, true);
  const size = tail.getUint32(end + 12, true);
  const directoryStart = tail.getUint32(end + 16, true);
  if (!count || count > MAX_FILES + 1 || count !== tail.getUint16(end + 8, true) || size > 4 * MIB ||
      directoryStart + size !== base + end) throw invalid();
  const central = await view(file.slice(directoryStart, directoryStart + size));
  const entries = new Map<string, ZipEntry>();
  let cursor = 0;
  for (let index = 0; index < count; index++) {
    if (cursor + 46 > size || central.getUint32(cursor, true) !== 0x02014b50) throw invalid();
    const flags = central.getUint16(cursor + 8, true);
    const method = central.getUint16(cursor + 10, true);
    const crc = central.getUint32(cursor + 16, true);
    const compressed = central.getUint32(cursor + 20, true);
    const unpacked = central.getUint32(cursor + 24, true);
    const nameSize = central.getUint16(cursor + 28, true);
    const next = cursor + 46 + nameSize + central.getUint16(cursor + 30, true) + central.getUint16(cursor + 32, true);
    const offset = central.getUint32(cursor + 42, true);
    if ((flags & ~0x800) || method || compressed !== unpacked || !unpacked || !nameSize ||
        nameSize > 1024 || next > size || central.getUint16(cursor + 34, true) || offset + 30 + compressed > directoryStart) throw invalid();
    const name = decoder.decode(new Uint8Array(central.buffer, cursor + 46, nameSize));
    if (badName.test(name) || entries.has(name) || (name !== 'manifest.json' && !audioName.test(name))) throw invalid();
    entries.set(name, { offset, size: unpacked, crc, name, flags });
    cursor = next;
  }
  if (cursor !== size) throw invalid();
  return { entries, directoryStart };
}

const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
  let crc = index;
  for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  return crc;
});

async function verifiedFile(file: Blob, entry: ZipEntry, directoryStart: number): Promise<Blob> {
  const h = await view(file.slice(entry.offset, entry.offset + 30));
  if (h.getUint32(0, true) !== 0x04034b50 || h.getUint16(6, true) !== entry.flags ||
      h.getUint16(8, true) || h.getUint32(14, true) !== entry.crc ||
      h.getUint32(18, true) !== entry.size || h.getUint32(22, true) !== entry.size) throw invalid();
  const nameStart = entry.offset + 30;
  const nameEnd = nameStart + h.getUint16(26, true);
  const start = nameEnd + h.getUint16(28, true);
  if (nameEnd - nameStart > 1024 || start + entry.size > directoryStart ||
      decoder.decode(await file.slice(nameStart, nameEnd).arrayBuffer()) !== entry.name) throw invalid();
  const blob = file.slice(start, start + entry.size);
  const reader = blob.stream().getReader();
  let crc = 0xffffffff;
  try {
    for (;;) {
      const result = await reader.read();
      if (result.done) break;
      for (const byte of result.value) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
    }
  } finally { reader.releaseLock(); }
  if (((crc ^ 0xffffffff) >>> 0) !== entry.crc) throw invalid();
  return blob;
}

async function audioType(blob: Blob): Promise<string> {
  const p = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
  if (p.length < 12) throw new Error('Ses dosyası eksik.');
  const str = (start: number, bytes: number) => String.fromCharCode(...p.slice(start, start + bytes));
  if (str(0, 4) === 'fLaC') return 'audio/flac';
  if (str(0, 4) === 'OggS') return 'audio/ogg';
  if (str(0, 4) === 'RIFF' && str(8, 4) === 'WAVE') return 'audio/wav';
  if (str(4, 4) === 'ftyp') return 'audio/mp4';
  if (p[0] === 0xff && (p[1] & 0xf6) === 0xf0) return 'audio/aac';
  if (str(0, 3) === 'ID3' || (p[0] === 0xff && (p[1] & 0xe0) === 0xe0 && (p[1] & 6) !== 0)) return 'audio/mpeg';
  throw new Error('Geçerli bir ses dosyası değil.');
}

export type ZipRestoreResult = { restored: number; skipped: number; invalidRecords: number; invalidArchives: number; writeErrors: number };

export async function restoreAudioZips(
  files: readonly Blob[],
  save: (item: MediaItem, blob: Blob) => Promise<boolean>,
  onProgress?: (result: ZipRestoreResult) => void,
): Promise<ZipRestoreResult> {
  const result: ZipRestoreResult = { restored: 0, skipped: 0, invalidRecords: 0, invalidArchives: 0, writeErrors: 0 };
  for (const file of files) {
    try {
      const { entries, directoryStart } = await readStoredZip(file);
      const manifest = entries.get('manifest.json');
      if (!manifest || manifest.size > MAX_MANIFEST_BYTES) throw invalid();
      const unpacked = await verifiedFile(file, manifest, directoryStart);
      const records: unknown = JSON.parse(decoder.decode(await unpacked.arrayBuffer()));
      if (!Array.isArray(records) || !records.length || records.length > MAX_FILES) throw invalid();
      const names = new Set<string>();
      for (const data of records) {
        let item: MediaItem;
        let blob: Blob;
        try {
          const row = record(data);
          if (typeof row.name !== 'string' || !audioName.test(row.name) || names.has(row.name)) throw invalid();
          const entry = entries.get(row.name);
          if (!entry || (row.sizeBytes !== undefined && row.sizeBytes !== entry.size)) throw invalid();
          item = validItem(row.item);
          names.add(row.name);
          const raw = await verifiedFile(file, entry, directoryStart);
          blob = raw.slice(0, raw.size, await audioType(raw));
        } catch { result.invalidRecords++; onProgress?.({ ...result }); continue; }
        try {
          if (await save(item, blob)) result.restored++;
          else result.skipped++;
        } catch { result.writeErrors++; }
        onProgress?.({ ...result });
      }
      // Files unlisted in the manifest are never imported.
    } catch { result.invalidArchives++; onProgress?.({ ...result }); }
  }
  return result;
}
