const utf8 = new TextDecoder('utf-8', { fatal: true });

// Characters Windows-1252 displays instead of bytes 0x80 through 0x9F.
const windows1252 = Array.from('€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008DŽ\u008F\u0090‘’“”•–—˜™š›œ\u009DžŸ');
const windows1252Bytes = new Map(windows1252.map((character, index) => [character, index + 0x80]));

const turkishLetters: Record<string, string> = {
  'Ð': 'Ğ',
  'ð': 'ğ',
  'Ý': 'İ',
  'ý': 'ı',
  'Þ': 'Ş',
  'þ': 'ş',
};

function legacyByte(character: string): number {
  return windows1252Bytes.get(character) ?? character.charCodeAt(0);
}

function repairUtf8(text: string): string {
  // Decode one damaged sequence at a time so valid Unicode elsewhere stays intact.
  let result = '';
  let index = 0;
  while (index < text.length) {
    const first = text.charCodeAt(index);
    const width = first >= 0xC2 && first <= 0xDF ? 2
      : first >= 0xE0 && first <= 0xEF ? 3
      : first >= 0xF0 && first <= 0xF4 ? 4
      : 0;

    if (width && index + width <= text.length) {
      const bytes = Array.from(text.slice(index + 1, index + width), legacyByte);
      if (bytes.length === width - 1 && bytes.every((byte) => byte >= 0x80 && byte <= 0xBF)) {
        try {
          result += utf8.decode(Uint8Array.of(first, ...bytes));
          index += width;
          continue;
        } catch {
          // An incomplete or invalid sequence has no unambiguous repair.
        }
      }
    }

    result += text[index];
    index++;
  }

  return result;
}

export function repairTrackLabel(text: string, language?: string): string {
  if (typeof text !== 'string') return '';
  let label = repairUtf8(text);
  if (label !== text) label = repairUtf8(label);
  if (/(?:Türkçe|Turkish)|^tr(?:-TR)?$/i.test(language ?? '')) {
    // ISO-8859-9 Turkish letters misread as Western European text.
    label = label.replace(/[ÐðÝýÞþ]/g, (character) => turkishLetters[character]);
  }
  return label.normalize('NFC')
    .replace(/([\p{L}\p{N}])_+(?=[\p{L}\p{N}])/gu, '$1 ')
    .trim();
}
