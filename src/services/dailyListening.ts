import type { DownloadRecord, MediaItem } from '../types/media';

const dailyCalendar = new Intl.DateTimeFormat('en', {
  timeZone: 'Europe/Istanbul', year: 'numeric', month: 'numeric', day: 'numeric',
});

export function listeningDay(date = new Date()): number {
  const parts = Object.fromEntries(dailyCalendar.formatToParts(date).map(({ type, value }) => [type, value]));
  return Math.floor(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day)) / 86_400_000);
}

export function pickDailyListening(downloads: DownloadRecord[], hiddenIds: readonly string[], day: number): MediaItem | undefined {
  const hidden = new Set(hiddenIds);
  const eligible = downloads.filter(({ contentId, item, sizeBytes }) =>
    sizeBytes > 0 && !hidden.has(contentId) && item.categoryId !== 'kuran');
  eligible.sort((a, b) => a.contentId < b.contentId ? -1 : a.contentId > b.contentId ? 1 : 0);
  if (!eligible.length) return undefined;
  return eligible[((day % eligible.length) + eligible.length) % eligible.length].item;
}
