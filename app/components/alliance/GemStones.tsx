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
export function StoneLibrary() {
  return <svg width="0" height="0" aria-hidden="true" style={{position:'absolute'}}>
    <defs>
      <linearGradient id="duel-gold" x2="0" y2="1"><stop stopColor="#fffec1"/><stop offset="1" stopColor="#ffae2d"/></linearGradient>
      <linearGradient id="duel-glass" x2="1" y2="1"><stop stopColor="#fff"/><stop offset=".52" stopColor="#6cefff"/><stop offset=".55" stopColor="#1296dd"/><stop offset="1" stopColor="#ceffff"/></linearGradient>
      <symbol id="gem-ogru" viewBox="0 0 48 48">
        <path fill="#0b1731" stroke="#91ffdd" strokeWidth="2" d="M3 34 10 13Q24-5 38 13L45 34 34 43H14Z"/>
        <path fill="#238d81" d="M6 32 13 13 24 6 36 14 41 30 32 17 24 13 14 18Z"/>
        <path fill="#ffdb9a" d="M10 21Q24 26 38 21L33 29H15Z"/>
        <path stroke="#101934" strokeWidth="3" d="m14 23 7 3m13-3-7 3"/>
        <path fill="#55ffd1" d="m12 29 12 3 12-3-12 11Z"/>
      </symbol>
      <symbol id="gem-qutb" viewBox="0 0 48 48">
        <path fill="#ff5018" stroke="#ffcf58" strokeWidth="1.6" d="M21 43Q-3 41 7 17L11 24Q18 17 16 4 28 16 24 27L28 22Q31 36 21 43Z"/>
        <path fill="#fff589" d="M17 42Q7 38 17 25L19 32 23 28Q24 40 17 42Z"/>
        <path stroke="#cbffff" strokeWidth="2.8" strokeLinecap="round" fill="none" d="M35 7V40M25 15 45 32M25 32 45 15M31 10l4 4 4-4M31 37l4-4 4 4M27 13v5h-4m20-5v5h4M27 34v-5h-4m20 5v-5h4"/>
      </symbol>
      <symbol id="gem-felaket" viewBox="0 0 48 48">
        <path fill="#ffb550" stroke="#ffe2a2" d="m2 28 7-18 8 9 6-14 5 19-8 15H3Z"/>
        <path fill="#542331" d="M14 10 9 25h7L9 41l14-21h-7L20 9Z"/>
        <path fill="#20baff" stroke="#d8ffff" strokeWidth="2" d="M12 40Q23 36 25 21 32 3 46 19 35 14 35 25T46 34Q36 47 12 40Z"/>
        <path fill="none" stroke="white" strokeWidth="2" d="M22 38Q29 35 30 23M39 22l4 2"/>
      </symbol>
      <symbol id="gem-duman" viewBox="0 0 48 48">
        <path fill="#d0e1ff" d="M9 29C-2 26 4 16 10 16 8 3 29 1 31 14 42 9 49 25 39 29Z"/>
        <path fill="none" stroke="#fff" strokeWidth="3.6" strokeLinecap="round" d="M5 34h25q11 0 11-5M13 40h20M11 22q1-4 6-3 0-9 8-8"/>
      </symbol>
      <symbol id="gem-joker" viewBox="0 0 48 48">
        <path fill="#fff2df" d="M9 18H39L35 35 24 44 13 35Z"/>
        <path fill="#ff3e99" stroke="#ffaddb" strokeWidth="1.6" d="M5 16Q5 3 19 11L24 3 29 11Q43 3 43 16L35 13 35 21H13L12 13Z"/>
        <path fill="#390d45" d="m12 23 10 4-4 3Zm24 0-10 4 4 3ZM16 32q8 5 16 0-8 14-16 0"/>
        <g fill="#ffeb61"><circle cx="5" cy="17" r="3"/><circle cx="43" cy="17" r="3"/><circle cx="24" cy="5" r="3"/></g>
      </symbol>
      <symbol id="gem-guzgu" viewBox="0 0 48 48">
        <path stroke="#ffe489" strokeWidth="5" strokeLinecap="round" d="m19 31-7 11"/>
        <ellipse transform="rotate(28 27 19)" cx="27" cy="19" rx="13" ry="16" fill="url(#duel-glass)" stroke="#ffe28a" strokeWidth="3"/>
        <path fill="white" d="m11 5 2 6 5 2-5 2-2 6-2-6-6-2 6-2Z"/>
      </symbol>
      <symbol id="gem-tikanli" viewBox="0 0 48 48">
        <g stroke="#e6ff94" strokeWidth="3.4" strokeLinecap="round"><path d="m5 10 38 28M5 38 43 10M9 20l7-12m17 32 7-12M8 28l7 12M33 8l7 12"/></g>
        <path fill="#fffbd2" d="M17 17 24 21 31 17 28 24 31 31 24 28 17 31 20 24Z"/>
      </symbol>
      <symbol id="gem-sehrbaz" viewBox="0 0 48 48">
        <path fill="#9960fa" stroke="#efd8ff" strokeWidth="2" d="m8 33 12-25 15-4-7 10 11 19 6 5q-21 9-42 0Z"/>
        <path fill="#ffdb7a" d="m24 13 2 6 6 1-5 4 1 6-5-3-6 3 2-6-4-5 6 1ZM10 30q12 6 28 0l1 5q-14 6-31 0Z"/>
      </symbol>
      <symbol id="gem-casus" viewBox="0 0 48 48">
        <path fill="#17132b" stroke="#ff9295" strokeWidth="2" d="M3 18 11 15 15 5 24 8 33 5 37 15 45 18 45 21H3Z"/>
        <path fill="#fff1dc" d="M5 23H43L38 32H29L24 27 19 32H10ZM4 31 22 37 19 45ZM44 31 26 37 29 45Z"/>
        <path stroke="#ff244d" strokeWidth="3" d="M12 14H36"/>
      </symbol>
      <symbol id="gem-2x" viewBox="0 0 48 48">
        <path fill="url(#duel-gold)" d="M5 14Q7 7 17 7C32 7 30 22 22 27L14 33H25L24 40H2L3 33 17 22Q25 13 15 14L10 19Z M27 17H35L37 23 41 17H48L40 29 45 40H37L34 34 30 40H23L31 28Z"/>
      </symbol>
      <symbol id="gem-qaya" viewBox="0 0 48 48">
        <path stroke="#ffca97" strokeWidth="2" fill="#9a675f" d="M4 15 13 5 34 4 44 15 40 34 32 43H16L7 34Z"/>
        <path fill="#ffe1b3" d="M5 15 14 6 32 5 23 13 24 21ZM8 29 18 33 16 41 10 34ZM39 29 31 33 32 41 38 34Z"/>
        <path stroke="#341e37" strokeWidth="5" d="M9 21 21 25M39 21 27 25M17 35H31"/>
        <path stroke="#ffea66" strokeWidth="2" d="M11 22 20 25M37 22 28 25"/>
      </symbol>
    </defs>
  </svg>;
}
export function Stone({id}:{id:string}) {
  return <svg viewBox="0 0 48 48" aria-hidden="true"><use href={'#gem-'+id}/></svg>;
}
