/** The confirmed rules for the upcoming real-player Match-3 mode.
 * Keep this separate from the existing card-battle definitions and AI practice engine. */
export type Match3CardRule = {
  energy: 3 | 4 | 5;
  description: string;
};

const MATCH3_CARD_RULES: Record<string, Match3CardRule | undefined> = {
  ogru: { energy: 3, description: 'Rəqibin mövcud döyüş XP-sindən 40 XP-yə qədər oğurlayıb öz xalına əlavə edir. 2X aktivdirsə, oğurlanan məbləğ 80 XP-yə qədər artır.' },
  qutb: { energy: 3, description: 'Od: rəqibin mümkün 5 daşlıq birləşməsini yandırır. 5 yoxdursa 4+3, 4 də yoxdursa iki 3 daşlıq birləşməni yandırır. Yanan daşlar XP və enerji vermir, yerlərinə yeni daşlar düşür. Buz: 3 saniyə rəqibin XP qazanmasını və daşlarının 25%-ni dondurur.' },
  felaket: { energy: 3, description: 'Zəlzələ: rəqibin sahəsini 3 saniyə titrədir və gedişini bloklayır. Sunami: rəqibin gedişlərini 3 saniyə bloklayır. Hər ikisində ümumi döyüş taymeri davam edir.' },
  duman: { energy: 4, description: 'Rəqibin daşlarının yarısını (50%) 3 saniyə gizlədir.' },
  joker: { energy: 4, description: 'Rəqibin istifadəyə hazır kartlarından birinin ehtiyat haqqını oğurlayır və həmin kartın effektini tətbiq edir. Hazır kart yoxdursa öz istifadə haqqını saxlayır.' },
  guzgu: { energy: 4, description: 'Rəqibin növbəti mənfi kart effektini özünə geri qaytarır.' },
  tikanli: { energy: 4, description: 'Rəqibin oyun sahəsində iki sütunu 3 saniyə bloklayır.' },
  sehrbaz: { energy: 5, description: 'Rəqibin daşlarını yenidən qarışdırır. Toplanmış kart enerjisi və istifadə haqları silinmir.' },
  casus: { energy: 5, description: '10 saniyə ərzində rəqibin kartlarının enerji barlarını və toplanmış istifadə haqlarını göstərir.' },
  '2x': { energy: 5, description: 'Növbəti 3 kart aktivləşdirməsində qazanılan əsas XP-ni və Oğru kartı ilə oğurlanan XP-ni ikiqat artırır.' },
  qaya: { energy: 5, description: 'Daş adam müdafiə qalxanı yaradır. Rəqibin növbəti zərərli kart effektini bloklayır və sonra qalxan yox olur.' },
};

export function getMatch3CardRule(id: string): Match3CardRule | undefined {
  return MATCH3_CARD_RULES[id];
}

export function match3RuleStats(rule: Match3CardRule): string {
  return `Enerji: ${rule.energy} · Dolma: ${rule.energy * 2} daş · Aktivləşdirmə: +${rule.energy} XP`;
}

export const MATCH3_RULES_NOTE =
  'Daşların birləşməsi XP vermir, yalnız uyğun kartın barını doldurur. Hər tam dolma 1 istifadə haqqı yaradır; haqlar yığılır və hər aktivləşdirmədə biri sərf olunur. Qalan haqlar döyüş sonunda silinir. Müddətli effektlər ardıcıl istifadə olunanda müddətləri toplanır.';
