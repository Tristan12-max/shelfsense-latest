(function(){
  try{
    const pref=(localStorage.getItem('ss_theme')||'system').toLowerCase();
    const resolved=pref==='system'?(window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):pref;
    document.documentElement.dataset.theme=resolved==='dark'?'dark':'light';
    document.documentElement.style.colorScheme=resolved==='dark'?'dark':'light';
  }catch(e){}
})();
