import type { CSSProperties } from 'react';

export const stones: Record<string,[string,string,string]> = {
  ogru:['Oğru','#47f3be','#075549'], qutb:['Od / Buz','#ffad52','#a33322'],
  felaket:['Zəlzələ / Sunami','#55dfff','#1848ac'], duman:['Duman','#c8dcff','#485486'],
  joker:['Joker','#ff79d5','#8f186a'], guzgu:['Güzgü','#68f5ff','#126b99'],
  tikanli:['Məftil','#e3fd78','#526504'], sehrbaz:['Sehrbaz','#c28aff','#49239d'],
  casus:['Cəsus','#ff696b','#9c1537'], '2x':['2X','#ffe267','#ac590e'], qaya:['Daş adam','#ff9968','#854933']
};
export function tint(id:string) {
  return {'--glow':stones[id][1],'--shade':stones[id][2]} as CSSProperties;
}
const frames:Record<string,[number,number,number]> = {
  '2x':[122,50,52],
  'guzgu':[135,50,47],
  'joker':[144,51,40],
  'felaket':[121,50,49],
  'casus':[150,51,37],
  'duman':[131,50,49],
  'ogru':[149,48,36],
  'qaya':[145,54,34],
  'qutb':[120,50,47],
  'sehrbaz':[120,50,49],
  'tikanli':[125,50,50],
};
export function portrait(id:string) {
  const [width,x,y]=frames[id];
  return { width:width+'%', left:'50%',top:'50%', transform:'translate(-'+x+'%,-'+y+'%)' };
}
