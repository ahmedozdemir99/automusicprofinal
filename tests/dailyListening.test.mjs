import assert from 'node:assert/strict';
import test from 'node:test';
import { listeningDay, pickDailyListening } from '../src/services/dailyListening.ts';

const track = (id, categoryId = 'music', sizeBytes = 10) => ({
  contentId: id, item: { contentId: id, categoryId }, sizeBytes, savedAt: 10, mimeType: 'audio/mpeg',
});

test('Türkiye date advances across midnight rather than at UTC midnight', () => {
  const before = listeningDay(new Date('2026-12-11T20:59:00Z'));
  const after = listeningDay(new Date('2026-12-11T21:00:00Z'));
  assert.equal(after, before + 1);
});
test('rotates downloaded items independent of storage order and does not mutate input', () => {
  const tracks = [track('z'), track('a')];
  assert.equal(pickDailyListening(tracks, [], 1)?.contentId, 'z');
  assert.equal(pickDailyListening([...tracks].reverse(), [], 2)?.contentId, 'a');
  assert.equal(tracks[0].contentId, 'z');
});
test('ignores hidden items, Quran, zero bytes and empty downloads', () => {
  assert.equal(pickDailyListening([track('hide'), track('q', 'kuran'), track('zero', 'music', 0)], ['hide'], 0), undefined);
  assert.equal(pickDailyListening([], [], 1), undefined);
});
