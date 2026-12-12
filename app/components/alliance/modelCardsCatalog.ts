export interface ModelCardDef {
  id: string;
  folder: string;
  imageFolder: string;
  imageFile: string;
  title: string;
  emoji: string;
  accent: string;
  info: string;
}

const CARD_INFO = (description: string, energy: number, damage: string) =>
  `${description}\n\nEnerji dəyəri: ${energy}\nXP zərəri: ${damage}`;

/** 13 kartlıq döyüş hovuzu; informasiya bölməsində yalnız aktiv 11 kart göstərilir. */
export const MODEL_CARD_DEFS: ModelCardDef[] = [
  {
    id: '2x',
    folder: '2X karti',
    imageFolder: '2X kartı',
    imageFile: '2x kartı.jpeg',
    title: '2X Kartı',
    emoji: '✖️',
    accent: '#f59e0b',
    info: CARD_INFO('Bu kart istifadə edildikdə özündən əvvəl oynanılmış kartın XP zərərini ikiqat artırır.', 5, '50 XP'),
  },
  {
    id: 'casus',
    folder: 'casus karti',
    imageFolder: 'casus kartı',
    imageFile: 'casus kartı.jpeg',
    title: 'Cəsus Kartı',
    emoji: '🕵️',
    accent: '#64748b',
    info: CARD_INFO('Rəqibin seçdiyi beş kartdan təsadüfi iki kartı göstərir. Duman kartı heç vaxt aşkar edilmir.', 5, '0 XP'),
  },
  {
    id: 'duman',
    folder: 'duman karti',
    imageFolder: 'duman kartı',
    imageFile: 'duman kartı.jpeg',
    title: 'Duman Kartı',
    emoji: '🌫️',
    accent: '#94a3b8',
    info: CARD_INFO('Bu kartdan sonra oynanılan növbəti kartı gizlədir. Rəqib həmin kartın hansı kart olduğunu görə bilmir.', 4, '40 XP'),
  },
  {
    id: 'guzgu',
    folder: 'Güzgə karti',
    imageFolder: 'Güzgü kartı',
    imageFile: 'güzgü.jpeg',
    title: 'Güzgü Kartı',
    emoji: '🪞',
    accent: '#67e8f9',
    info: CARD_INFO('Rəqibin oynadığı kartın vurduğu XP zərərini ona geri qaytarır. Məsələn, rəqib sənə 50 XP zərər vurarsa, Güzgü həmin 50 XP zərəri rəqibə əks etdirir.', 4, 'Rəqibin vurduğu XP zərər qədər'),
  },
  {
    id: 'joker',
    folder: 'Joker karti',
    imageFolder: 'Joker kartı',
    imageFile: 'Joker.jpeg',
    title: 'Joker Kartı',
    emoji: '🃏',
    accent: '#a855f7',
    info: CARD_INFO('Rəqibin seçdiyi beş kartdan birini təqlid edir və həmin kartın xüsusiyyətlərini tətbiq edir.', 4, 'Təqlid etdiyi kartın XP zərəri qədər'),
  },
  {
    id: 'ogru',
    folder: 'ogru karti',
    imageFolder: 'oğru kartı',
    imageFile: 'oğru kartı.jpeg',
    title: 'Oğru Kartı',
    emoji: '🥷',
    accent: '#334155',
    info: CARD_INFO('Rəqibdən 40 XP oğurlayır və həmin xalı öz sahibinə keçirir.', 3, '40 XP'),
  },
  {
    id: 'qaya',
    folder: 'qaya (das karti)',
    imageFolder: 'qaya (daş kartı)',
    imageFile: 'qaya (daş adam) kartı.jpeg',
    title: 'Qaya Kartı',
    emoji: '🪨',
    accent: '#78716c',
    info: CARD_INFO('Rəqibin oynadığı kartı bloklayır və onun təsirinin həyata keçməsinə mane olur. Məsələn, rəqib 2X və ya Oğru kartı oynadıqda həmin kartın təsirini dayandıra bilər.', 5, '50 XP'),
  },
  {
    id: 'qul',
    folder: 'qul eden karti (zəncirlənmə)',
    imageFolder: 'qul eden kartı (zəncirlənmə)',
    imageFile: 'qul edən kartı (zəncirlənmə kartı).jpeg',
    title: 'Qul Edən Kartı',
    emoji: '⛓️',
    accent: '#b45309',
    info: 'Qul Edən Kartı (Zəncirlənmə)\nBu kart düşmən ittifaqa atıldıqda hədəf tərəfə xüsusi bildiriş göndərilir. Əgər kartın təsiri vaxtında dayandırılmazsa, ittifaq ağır bədəl ödəyir.\nDamage vurmaz — 0 xal XP zərər. Əsas təsiri rəqibin son 1 saatdakı ən yüksək 10 dəqiqəlik xal göstəricisini əldə etməkdir.\nMüdafiə və Klik Mexanizmi:\nKartın təsirini ləğv etmək və xal itkisinin qarşısını almaq üçün ittifaq üzvləri vaxtında klikləməlidirlər:\nBöyük klanlar: 7 klik\nOrta klanlar: 5 klik\nKiçik klanlar: 3 klik\n💡 Qeyd: Xalların və tələb olunan klik sayının ittifaqdakı istifadəçi sayına uyğun tənzimlənməsi kiçik klanların böyük klanlar qarşısında əzilməməsi üçündür. Mexanika tam ədalətli balans üzərində qurulub.',
  },
  {
    id: 'qutb',
    folder: 'qütblərin seçimi karti (od və buz)',
    imageFolder: 'qütblərin seçimi kartı (od və buz)',
    imageFile: 'qütblərin seçimi (od və buz).jpeg',
    title: 'Qütblərin Seçimi',
    emoji: '🔥',
    accent: '#ef4444',
    info: CARD_INFO('Kart oynanıldıqda iki təsirdən biri seçilir: Od rəqibdən 60 XP çıxır, Buz isə rəqibin enerjisini 3 vahid azaldır.', 3, 'Od — 60 XP; Buz — 0 XP'),
  },
  {
    id: 'sehrbaz',
    folder: 'sehrbaz karti',
    imageFolder: 'sehrbaz kartı',
    imageFile: 'sehrbaz kartı.jpeg',
    title: 'Sehrbaz Kartı',
    emoji: '🧙',
    accent: '#6366f1',
    info: CARD_INFO('Rəqibin seçdiyi beş kartdan birini təsadüfi şəkildə başqa kartla əvəz edir.', 5, '50 XP'),
  },
  {
    id: 'tikanli',
    folder: 'tikanli məftil karti',
    imageFolder: 'tikanlı məftil kartı',
    imageFile: 'tikanlı məftil kartı.jpeg',
    title: 'Tikanlı Məftil',
    emoji: '🪢',
    accent: '#ca8a04',
    info: CARD_INFO('Rəqibi özündən əvvəl oynadığı son kartı yenidən oynamağa məcbur edir. Təkrar oynanılan kartın təsiri yenidən tətbiq olunur.', 4, '40 XP'),
  },
  {
    id: 'felaket',
    folder: 'Təbii fəlakətlər karti',
    imageFolder: 'Təbii fəlakətlər kartı',
    imageFile: 'təbii fəlakətlər.jpeg',
    title: 'Təbii Fəlakətlər',
    emoji: '🌊',
    accent: '#0ea5e9',
    info: CARD_INFO('Kart oynanıldıqda iki fəlakətdən biri seçilir: Zəlzələ rəqibdən 100 XP çıxır, Sunami isə rəqibin enerjisini 4 vahid azaldır.', 3, 'Zəlzələ — 100 XP; Sunami — 0 XP'),
  },
  {
    id: 'usyan',
    folder: 'üsyan karti',
    imageFolder: 'üsyan kartı',
    imageFile: 'üsyan kartı.jpeg',
    title: 'Üsyan Kartı',
    emoji: '⚔️',
    accent: '#dc2626',
    info: 'Üsyan Kartı (Əks-Hücum)\nBu kart düşmən tərəfindən atılan "Qul edən" kartına qarşı öz ittifaqının içində qaldırılan üsyan və qisas mexanizmidir. Kart düşmənə deyil, birbaşa öz ittifaqına tətbiq edilir.\nDamage vurmaz — 0 xal XP zərər. Qul edən kartına qarşı istifadə olunur və uğurlu olduqda onun təsirini 2 dəfə artırır.\nMüdafiə və Klik Mexanizmi (İkiqat Çətinlik):\nÜsyanı uğurla başa çatdırmaq və dəstəkləmək üçün ittifaq üzvləri normal tələbdən iki dəfə çox klikləməlidirlər:\nBöyük klanlar: 14 klik\nOrta klanlar: 10 klik\nKiçik klanlar: 6 klik\n💡 Qeyd: Xalların və tələb olunan klik sayının ittifaqdakı istifadəçi sayına uyğun tənzimlənməsi kiçik klanların böyük klanlar qarşısında əzilməməsi üçündür. Mexanika tam ədalətli balans üzərində qurulub.',
  },
];

export const MODEL_CARD_INFO_DEFS = MODEL_CARD_DEFS.filter((card) => card.id !== 'qul' && card.id !== 'usyan');
export const MODEL_CARD_COUNT = MODEL_CARD_INFO_DEFS.length;

export function modelCardPublicUrl(folder: string, file: string): string {
  const encodedFolder = folder.split('/').map(encodeURIComponent).join('/');
  return `/models/${encodedFolder}/${encodeURIComponent(file)}`;
}

export function modelCardImageUrl(def: ModelCardDef): string {
  return modelCardPublicUrl(def.imageFolder, def.imageFile);
}

export function modelCardInfoUrls(def: ModelCardDef): string[] {
  return [
    modelCardPublicUrl(def.folder, 'info.json'),
    modelCardPublicUrl(def.folder, 'info.js'),
    modelCardPublicUrl(def.imageFolder, 'info.json'),
    modelCardPublicUrl(def.imageFolder, 'info.js'),
  ];
}

export interface ParsedModelCardInfo {
  title?: string;
  body: string;
  image?: string;
}

export function parseModelCardInfo(raw: string): ParsedModelCardInfo {
  let text = raw.replace(/^\uFEFF/, '').trim();
  if (text.startsWith('{}')) text = text.slice(2).trim();
  if (!text || text === '{}') return { body: '' };

  try {
    const json = JSON.parse(text) as unknown;
    if (typeof json === 'string') return { body: json.trim() };
    if (json && typeof json === 'object') {
      const rec = json as Record<string, unknown>;
      const body = [rec.desc, rec.info, rec.text, rec.description, rec.body]
        .map((v) => (typeof v === 'string' ? v.trim() : ''))
        .find(Boolean) ?? '';
      return {
        title: typeof rec.title === 'string' ? rec.title.trim() : undefined,
        body,
        image: typeof rec.image === 'string' ? rec.image.trim() : undefined,
      };
    }
  } catch {
    /* plain text info.json */
  }

  const firstLine = text.split(/\r?\n/, 1)[0]?.trim();
  return { title: firstLine, body: text };
}
