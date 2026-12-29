// Кнопка «На весь экран» у схем книги: таблицы и связи агрегатов. button — как схема добавляет кнопку в свою панель,
// pane — прокручиваемая область. Ссылка на место вне схемы сначала закрывает полный экран: под ним переход не виден.
export const FULL_JS = `
function fullScreen(box,pane,button){
  if(!document.fullscreenEnabled||!box.requestFullscreen)return;
  const on=()=>document.fullscreenElement===box;
  let place=[0,0],goal='';
  const full=button('На весь экран',()=>{
    if(on())return document.exitFullscreen();
    place=[pane.scrollLeft,pane.scrollTop];
    box.requestFullscreen();
  });
  document.addEventListener('fullscreenchange',()=>{
    const was=full.textContent==='Выйти';
    full.textContent=on()?'Выйти':'На весь экран';
    if(!was||on())return;
    // после кадра: страница уже вернулась к прежним размерам и месту
    requestAnimationFrame(()=>{
      pane.scrollTo(...place);
      if(!goal)return;
      const hash=goal;goal='';
      if(location.hash===hash)document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView();
      else location.hash=hash;
    });
  });
  box.addEventListener('click',e=>{
    const a=e.target.closest('a[href^="#"]');
    if(!a||!on()||e.defaultPrevented||e.metaKey||e.ctrlKey||e.shiftKey)return;
    const hash=a.getAttribute('href');
    if(box.contains(document.getElementById(decodeURIComponent(hash.slice(1)))))return;
    e.preventDefault();goal=hash;document.exitFullscreen();
  });
}`;
export const FULL_CSS = `
.concept-full:fullscreen{display:flex;flex-direction:column;background:var(--book-bg);padding:16px}
.concept-full:fullscreen .map-tools{margin:0 0 12px}
.concept-full:fullscreen .concept-map{flex:1;min-height:0;max-height:none}
@media(min-width:800px){.concept-full:fullscreen .concept-map:not(.actual) svg{height:100%;min-width:0}}
`;
