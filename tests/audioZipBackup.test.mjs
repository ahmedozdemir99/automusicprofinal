import assert from 'node:assert/strict';
import { test } from 'node:test';
import JSZip from 'jszip';
import { restoreAudioZips } from '../src/services/audioZipBackup.ts';

const wav = 'RIFF0000WAVEfmt ';
const item = (id = 'local:music:örnek') => ({
  contentId: id, title: 'Örnek', artistId: 'artist', artistName: 'Deneme',
  album: 'Yerel', categoryId: 'custom', language: 'Türkçe', genre: 'Müzik',
  durationSec: 0, streamUrl: '', sourceProvider: 'local_file',
  downloadAllowed: true, licenseName: 'Yerel Dosya', format: 'WAV',
  motif: 'custom', isLocalFile: true,
});

async function makeZip(rows, entries, compression = 'STORE') {
  const zip = new JSZip();
  for (const [name, body] of Object.entries(entries)) zip.file(name, body);
  zip.file('manifest.json', JSON.stringify(rows));
  return new Blob([await zip.generateAsync({ type: 'uint8array', compression })]);
}

test('restores current and older AutoMusicPro ZIP parts and never overwrites', async () => {
  const name = '1-Deneme - Örnek.wav';
  const local = item();
  const zip = await makeZip([{ name, item: { ...local, unrelatedField: true } }], { [name]: wav });
  const current = await makeZip([{ name, item: local, sizeBytes: wav.length }], { [name]: wav });
  const stored = new Map();
  const result = await restoreAudioZips([zip, current], async (media, blob) => {
    assert.equal(media.unrelatedField, undefined);
    if (stored.has(media.contentId)) return false;
    stored.set(media.contentId, blob);
    return true;
  });
  assert.deepEqual(result, { restored: 1, skipped: 1, invalidRecords: 0, invalidArchives: 0, writeErrors: 0 });
  assert.equal(stored.get(local.contentId).type, 'audio/wav');
  assert.equal(await stored.get(local.contentId).text(), wav);
});

test('skips unsafe metadata, missing or invalid audio and reports write failures separately', async () => {
  const zip = await makeZip([
    { name: 'bad-url.wav', item: { ...item('bad'), coverUrl: '//example.org/image' } },
    { name: 'not-audio.wav', item: item('html') },
    { name: 'missing.wav', item: item('missing') },
    { name: 'write.wav', item: item('write') },
    { name: 'ok.wav', item: item('ok') },
    { name: 'ok.wav', item: item('duplicate') },
  ], { 'bad-url.wav': wav, 'not-audio.wav': '<html>fake audio</html>', 'write.wav': wav, 'ok.wav': wav });
  const seen = [];
  const result = await restoreAudioZips([zip], async media => {
    seen.push(media.contentId);
    if (media.contentId === 'write') throw new DOMException('full', 'QuotaExceededError');
    return true;
  });
  assert.deepEqual(seen, ['write', 'ok']);
  assert.deepEqual(result, { restored: 1, skipped: 0, invalidRecords: 4, invalidArchives: 0, writeErrors: 1 });
});

test('rejects compressed archives, unsafe names and broken manifests without writing', async () => {
  const compact = await makeZip([{ name: 'test.wav', item: item() }], { 'test.wav': wav }, 'DEFLATE');
  const unsafeNames = await makeZip([{ name: '../test.wav', item: item() }], { '../test.wav': wav });
  const badManifest = await makeZip({ malformed: true }, { 'test.wav': wav });
  const result = await restoreAudioZips([compact, unsafeNames, badManifest], async () => {
    assert.fail('invalid ZIP must not write');
  });
  assert.equal(result.invalidArchives, 3);
  assert.equal(result.restored, 0);
});

test('rejects altered entry checksum or mismatched manifest length', async () => {
  const valid = await makeZip([{ name: 'test.wav', item: item() }], { 'test.wav': wav });
  const bytes = new Uint8Array(await valid.arrayBuffer());
  const header = new DataView(bytes.buffer);
  const audioStart = 30 + header.getUint16(26, true) + header.getUint16(28, true);
  bytes[audioStart + 5] ^= 1;
  const wrongLength = await makeZip([{ name: 'test.wav', item: item(), sizeBytes: 999 }], { 'test.wav': wav });
  const result = await restoreAudioZips([new Blob([bytes]), wrongLength], async () => {
    assert.fail('invalid audio must not write');
  });
  assert.equal(result.invalidRecords, 2);
  assert.equal(result.restored, 0);
});
