// Тема книги: цвета и переключатель «как в системе / светлая / тёмная». Цвета — переменные --book-*: стили проекта
// (profile.yaml: render.css) переопределяют их, а со своими переменными проекта (--bg, --muted) они не спорят.
// light-dark() следует за color-scheme корня: переключателю достаточно сменить его.
const COLORS                                                = {
  bg: ['#ffffff', '#0e151f'], fg: ['#192b42', '#ebf2fa'], muted: ['#52647c', '#a6b6cc'], line: ['#dbe3eb', '#303e4e'],
  soft: ['#f5f8fc', '#141d29'], link: ['#155fbd', '#88bcff'], cur: ['#dfedff', '#203c5a'],
  ok: ['#1a7f37', '#3fb950'], 'ok-bg': ['#dafbe1', '#12261e'], bad: ['#bc4c00', '#f0883e'], 'bad-bg': ['#fff1e5', '#2d1b0e'],
};
export const COLOR_CSS = `
:root{color-scheme:light dark;${Object.entries(COLORS).map(([k, [light, dark]]) => `--book-${k}:light-dark(${light},${dark})`).join(';')}}
:root[data-theme-choice=light]{color-scheme:light}:root[data-theme-choice=dark]{color-scheme:dark}
@media print{:root:root{color-scheme:light}}
`;

const TEXT                                                                               = {
  ru: ['Тема', 'Как в системе', 'Светлая', 'Тёмная'], en: ['Theme', 'System', 'Light', 'Dark'],
};
// Без JavaScript переключателя нет: тема — по системе.
export function themeHtml(lang        )         {
  const [title, ...names] = TEXT[lang] ?? TEXT.en;
  return `<div class="theme" role="group" aria-label="${title}" hidden>` +
    ['system', 'light', 'dark'].map((v, i) => `<button type="button" data-theme-set="${v}">${names[i]}</button>`).join('') + '</div>';
}
export const THEME_CSS = `
.theme{display:flex;flex:none;margin-bottom:16px;border:1px solid var(--book-line);border-radius:8px;overflow:hidden}
.theme button{flex:auto;border:0;border-left:1px solid var(--book-line);background:var(--book-bg);color:var(--book-fg);font:inherit;font-size:12.5px;padding:6px 4px;cursor:pointer}
.theme button:first-child{border-left:0}.theme button:hover,.theme button[aria-pressed=true]{background:var(--book-cur)}
.theme button[aria-pressed=true]{font-weight:650}.theme button:focus-visible{outline-offset:-3px}
@media(max-width:860px){.theme{max-width:340px}}
`;
// В <head>, до стилей: страница сразу в выбранной теме. data-theme и класс dark — действующая тема, их ждут стили проектов.
// Хранилище браузера бывает закрыто (file:// в части браузеров) — тогда выбор действует до ухода со страницы.
export const THEME_JS = `
{
  const root=document.documentElement,key='specscript-book-theme',system=matchMedia('(prefers-color-scheme:dark)');
  let choice='system';
  const read=()=>{try{choice=localStorage.getItem(key)||'system'}catch{}};
  const show=()=>{
    if(choice!=='light'&&choice!=='dark')choice='system';
    const dark=choice==='dark'||choice==='system'&&system.matches;
    root.dataset.themeChoice=choice;root.dataset.theme=dark?'dark':'light';root.classList.toggle('dark',dark);
    for(const b of document.querySelectorAll('[data-theme-set]'))b.setAttribute('aria-pressed',String(b.dataset.themeSet===choice));
  };
  read();show();
  system.addEventListener('change',show);
  addEventListener('storage',e=>{if(e.key===key){read();show()}});
  addEventListener('pageshow',e=>{if(e.persisted){read();show()}});
  addEventListener('DOMContentLoaded',()=>{
    document.querySelector('.theme').hidden=false;show();
    for(const b of document.querySelectorAll('[data-theme-set]'))b.addEventListener('click',()=>{
      choice=b.dataset.themeSet;try{localStorage.setItem(key,choice)}catch{}
      show();
    });
  });
}`;
