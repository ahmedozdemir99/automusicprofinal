const defs = [
  ["nostalji", "Nostalji", "Eski plaklar ve dönem kayıtları", "Türkçe", "Nostalji"],
  ["karadeniz", "Karadeniz", "Kemençe, tulum ve yayla ezgileri", "Türkçe", "Karadeniz"],
  ["arapca", "Arapça müzik", "Klasik ud ve Arap sanatçılar", "Arapça", "Arapça müzik"],
  ["azerice", "Azerice müzik", "Muğam ve Azerbaycan eserleri", "Azerice", "Azerice müzik"],
  ["lazca", "Lazca müzik", "Doğu Karadeniz geleneksel ezgileri", "Lazca / Türkçe", "Lazca müzik"],
  ["turkuler", "Türküler", "Anadolu halk müziği", "Türkçe", "Türkü"],
  ["arabesk", "Arabesk", "Arabesk müzik", "Türkçe", "Arabesk"],
  ["fantezi", "Fantezi", "Duygusal yaylılar, güçlü vokaller ve fantezi klasikleri", "Türkçe", "Fantezi"],
  ["turk_sanat", "Türk sanat müziği", "Fasıl ve klasik Türk müziği", "Türkçe", "Türk sanat müziği"],
  ["turk_pop", "Türk pop", "Türkçe pop müzik", "Türkçe", "Pop"],
  ["turk_rock", "Türk rock", "Anadolu rock ve modern rock", "Türkçe", "Rock"],
  ["ozgun", "Özgün müzik", "Özgün müzik eserleri", "Türkçe", "Özgün müzik"],
  ["ilahi", "İlahi", "Türkçe ilahiler", "Türkçe", "İlahi"],
  ["ezgi", "Ezgi", "Manevi ezgiler", "Türkçe", "Ezgi"],
  ["nesid", "Neşid", "Vokal neşid kayıtları", "Türkçe / Arapça", "Neşid"],
  ["zikirli_ilahiler", "Zikirli ilahiler", "Zikirli ilahiler", "Türkçe", "Zikirli ilahi"],
  ["tasavvuf", "Tasavvuf müziği", "Ney ve tasavvuf eserleri", "Türkçe", "Tasavvuf"],
  ["kuran", "Kur'an-ı Kerim", "114 sure ve 6 kari", "Arapça", "Kur'an Tilaveti"],
];

export const defaultCategories = defs.map(([id, name, subtitle, language, genre], i) => ({
  id,
  name,
  subtitle,
  language,
  genre,
  order: i + 1,
  motif: id,
  accentHex: "#D4AF37",
  archiveQuery: "",
  isQuran: id === "kuran",
}));

// The shared catalog does not store or return personal categories.
export async function onRequestGet() {
  return Response.json(
    { categories: defaultCategories, playlistsSummary: [] },
    { headers: { "Cache-Control": "no-store" } }
  );
}
