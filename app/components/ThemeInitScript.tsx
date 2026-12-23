import Script from 'next/script';

const THEME_INIT = `(function(){try{
  var LANGS={az:1,en:1,ru:1,tr:1};
  var lang=localStorage.getItem('gesbx_app_language_v1');
  var keys=Object.keys(localStorage);
  var best=null;
  for(var i=0;i<keys.length;i++){
    var activeId='guest';try{var profile=JSON.parse(localStorage.getItem('app_current_user_v6')||'null');if(profile&&profile.id)activeId=String(profile.id);}catch(e){}
    if(keys[i]!=='gesbx_user_settings_v1_'+activeId)continue;
    var raw=localStorage.getItem(keys[i]);
    if(!raw)continue;
    try{
      var s=JSON.parse(raw);
      if(!s)continue;
      var updated=typeof s.updatedAt==='number'?s.updatedAt:0;
      if(!best||updated>best.updatedAt)best={settings:s,updatedAt:updated};
    }catch(e){}
  }
  if(!LANGS[lang])lang=best&&LANGS[best.settings.language]?best.settings.language:'az';
  document.documentElement.lang=lang;
  var theme=best&&best.settings.appearance?best.settings.appearance.theme:'dark';
  if(theme!=='light'&&theme!=='dark'&&theme!=='system')theme='dark';
  var resolved=theme==='system'
    ?(window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light')
    :theme;
  document.documentElement.setAttribute('data-theme',resolved);
  document.documentElement.style.colorScheme=resolved;
}catch(e){
  document.documentElement.setAttribute('data-theme','dark');
  document.documentElement.style.colorScheme='dark';
  document.documentElement.lang='az';
}})();`;

export function ThemeInitScript() {
  return (
    <Script id="theme-init" strategy="beforeInteractive">
      {THEME_INIT}
    </Script>
  );
}
