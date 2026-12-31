// Запись пакета (package.json, настройки OpenCode) в отчёте: в адресе бывают логин, токен и параметры — в вывод они не попадают.

const REMOTE = /^[a-z][\w+.-]*:\/\/|^git@/i;

/** Откуда пакет — без самого адреса. */
export function sourceOf(spec: string): string {
  if (/^(github|gitlab|bitbucket|gist):|^git(\+[a-z]+)?:|^git@|\.git([?#]|$)/i.test(spec)) return 'из репозитория git';
  if (/^https?:/i.test(spec)) return 'архив по ссылке';
  if (/^(file:|link:|[.~/]|[a-z]:\\)/i.test(spec)) return 'папка или архив на диске';
  return 'из реестра npm';
}

// номер, тег выпуска или коммит; остальное после # — неизвестно что
const REF = /^(npm-[\w.-]{1,40}|v?\d+(\.\d+){0,2}[\w.-]{0,20}|semver:[\w.^~<>=| -]{1,40}|[0-9a-f]{7,40})$/;

/** Адрес без логина, параметров и непонятного хвоста; всё, что не адрес, — как есть. */
export function publicSpec(spec: string): string {
  const [, at, , ref] = /^([^?#]*)(\?[^#]*)?(?:#(.*))?$/s.exec(spec)!;
  if (!REMOTE.test(spec) && !/^(github|gitlab|bitbucket|gist|git\+?\w*):/i.test(spec)) return spec;
  return at!.replace(/^([a-z][\w+.-]*:(?:\/\/)?)[^/]*@/i, '$1') + (ref ? REF.test(ref) ? `#${ref}` : '#…' : '');
}

/** Чужой вывод (npm, git): логин и параметры в адресах скрыты. */
export const hideCredentials = (text: string) => text.replace(/\b([a-z][\w+.-]*:\/\/)[^\s/@"']+@/gi, '$1***@').replace(/\b([a-z][\w+.-]*:\/\/[^\s?"'#]+)\?[^\s"'#]+/gi, '$1?***');
