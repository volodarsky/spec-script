// Действия сценариев на экранах проекта (e2e --ui): браузер — Playwright проекта, знание экранов — в его адаптере (e2e-ui.d.ts).
import { existsSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { UiAction, UiAdapter } from '../e2e-ui.d.ts';
import type { Extra } from './e2e-auth.ts';
import { EnvironmentError, same, type E2EScenario, type E2EStep, type Observation } from './e2e-plan.ts';
import { DEFAULT_AT, givenIds, ownerOf, type IR } from './lib.ts';

export type Shown = { hidden: boolean; method?: string; path?: string; status?: number; body?: any; location?: string; observations: Observation[] };
export type Session = {
  offered: (s: E2EStep) => Promise<boolean | string | undefined>;   // видна ли кнопка; строка — экран не открылся; пусто — экран закрыт или адаптер не отвечает
  act: (s: E2EStep, route: { method: string; path: string }) => Promise<Shown>;
  see: (s: E2EStep) => Promise<Observation[]>;
  shot: (step: number) => Promise<string | undefined>;   // снимок экрана при расхождении — путь от каталога отчёта
  close: () => Promise<void>;
};
export type Ui = { dist: string; env: Record<string, string>; unfit: (x: E2EScenario) => string | undefined; extras: (x: E2EScenario) => Extra[];
  open: (x: E2EScenario, base: string, signIn?: (page: any) => Promise<void>) => Promise<Session>; close: () => Promise<void> };

const LIMIT = 7000;   // сколько ждать экран, если адаптер не задал timeout
const first = (e: unknown) => String((e as Error).message ?? e).replace(/\u001b\[\d+m/g, '').split('\n').filter(l => l.trim()).slice(0, 3).join(' ').slice(0, 400);

export async function loadUi(ir: IR, file: string, reportDir?: string): Promise<Ui> {
  const path = resolve(file);
  if (!existsSync(path)) throw new EnvironmentError(`--ui: нет файла ${file}`);
  let adapter: UiAdapter, chromium: any;
  try { adapter = (await import(pathToFileURL(path).href)).default; } catch (e) { throw new EnvironmentError(`--ui ${file}: ${first(e)}`); }
  if (!adapter?.commands || !adapter.dist || !adapter.roles) throw new EnvironmentError(`--ui ${file}: нет export default с dist, roles и commands`);
  const { timeout: limit = LIMIT, apiPrefix = '' } = adapter;
  if (!(Number.isFinite(limit) && limit > 0)) throw new EnvironmentError(`--ui ${file}: timeout — миллисекунды, больше нуля`);
  if (apiPrefix && !/^(\/[\w.~-]+)+$/.test(apiPrefix)) throw new EnvironmentError(`--ui ${file}: apiPrefix — путь вида /api, без косой черты в конце`);
  const dist = resolve(dirname(path), adapter.dist);
  if (!existsSync(join(dist, 'index.html'))) throw new EnvironmentError(`--ui: экраны не собраны — нет ${join(adapter.dist, 'index.html')}`);
  try {
    const m = await import(pathToFileURL(createRequire(path).resolve('@playwright/test')).href);
    chromium = m.chromium ?? m.default.chromium;
  } catch { throw new EnvironmentError(`--ui: рядом с ${file} не установлен @playwright/test`); }
  let browser: any;
  try { browser = await chromium.launch({ channel: adapter.channel ?? 'chrome' }); } catch (e) { throw new EnvironmentError(`--ui: браузер не запустился: ${first(e)}`); }

  const actionOf = (x: E2EScenario, s: E2EStep): UiAction => {
    const sc: any = s.sc, type = ownerOf(ir, sc.when.command)!, own = !(ir.aggregates[type].commands[sc.when.command] as any).factory;
    const target = own ? String(sc.when.on ?? givenIds(ir, sc.given, type)[0]) : undefined;
    return { scenario: x.id, title: x.title, command: sc.when.command, role: sc.when.actor, ...(sc.when.as && { actor: sc.when.as }), at: sc.when.at ?? DEFAULT_AT,
      args: sc.when.args, ...(target && { target }), given: sc.given, then: sc.then, ...('error' in sc.then && { error: sc.then.error }) };
  };
  return {
    dist, env: adapter.env?.(dist) ?? {},
    unfit(x) {
      const who = new Set(x.steps.map(s => { const w = (s.sc as any).when; return w && `${w.actor}|${w.as ?? ''}`; }));
      if (who.size > 1) return 'у шагов разные участники: экран открыт от имени одного';
      for (const s of x.steps) {
        const sc: any = s.sc;
        if (!s.net) return s.reason ?? `${s.operation}: выполняет таймер, а не экран`;
        if (!sc.when) return `${s.operation}: на экране повторяются только команды`;
        if (!adapter.roles.includes(sc.when.actor)) return `экранов для роли ${sc.when.actor} нет`;
        if (!adapter.commands[sc.when.command]) return `${s.operation}: в адаптере экранов нет этой команды`;
        const why = adapter.unfit?.(actionOf(x, s));
        if (why) return why;
      }
      return;
    },
    extras: x => (adapter.given?.(actionOf(x, x.steps[0])) ?? []).map(r => ({ Type: r.type, ID: r.id, Status: r.status, Patch: r.data ?? {} })),
    async open(x, base, signIn) {
      const context = await browser.newContext({ baseURL: base, locale: adapter.locale ?? 'ru-RU', ...(adapter.timezoneId && { timezoneId: adapter.timezoneId }) });
      const page = await context.newPage(), crashes: string[] = [];
      page.setDefaultTimeout(limit);
      // экраны зовут API с префиксом, который у проекта снимает прокси: здесь его снимает браузер, страница этого не видит
      if (apiPrefix) await context.route((u: URL) => u.origin === new URL(base).origin && u.pathname.startsWith(`${apiPrefix}/`), (route: any) => {
        const u = new URL(route.request().url());
        u.pathname = u.pathname.slice(apiPrefix.length);
        return route.continue({ url: u.href });
      });
      page.on('pageerror', (e: Error) => crashes.push(first(e)));
      // войти один раз, перед первым шагом: часы браузера к этому времени уже стоят на моменте сценария
      let opened: Promise<boolean> | undefined;
      const start = (a: UiAction) => opened ??= (async () => {
        await page.clock.setFixedTime(new Date(a.at));
        return await adapter.open(page, a, signIn && (() => signIn(page))) !== 'hidden';
      })();
      const session: Session = {
        async offered(s) {
          const a = actionOf(x, s), ask = adapter.commands[a.command].offered;
          if (!ask) return;
          try {
            if (!await start(a)) return;
            await page.clock.setFixedTime(new Date(a.at));
            return await ask(page, a);
          } catch (e) { return first(e); }
        },
        async act(s, route) {
          const a = actionOf(x, s), observations: Observation[] = [];
          const no = (expectation: string, expected: unknown, actual: unknown) => observations.push({ expectation, source: 'ui', status: 'failed', expected, actual });
          await page.clock.setFixedTime(new Date(a.at));
          const stop = new AbortController(), sent: Promise<any> = new Promise(ok => {
            const on = (r: any) => { if (r.method() === route.method && new URL(r.url()).pathname === apiPrefix + route.path) { page.off('request', on); ok(r); } };
            page.on('request', on);
            stop.signal.addEventListener('abort', () => { page.off('request', on); ok(undefined); });
          });
          let hidden = false;
          try {
            hidden = !await start(a) || await adapter.commands[a.command].act(page, a) === 'hidden';
          } catch (e) { stop.abort(); no('действие на экране', 'выполнено', first(e)); return { hidden: false, observations }; }
          if (hidden) {
            stop.abort();
            if (!a.error) no('действие доступно на экране', 'да', 'экран его не предлагает');
            return { hidden: !!a.error, observations };
          }
          const timer = setTimeout(() => stop.abort(), limit), request = await sent;
          clearTimeout(timer);
          if (!request) { no('экран отправил запрос', `${route.method} ${apiPrefix}${route.path}`, 'запроса не было'); return { hidden: false, observations }; }
          const r = await request.response();
          if (!r) { no('ответ на запрос экрана', 'получен', request.failure()?.errorText ?? 'нет'); return { hidden: false, observations }; }
          let body: any;
          try { body = JSON.parse(await r.text()); } catch { /* не JSON */ }
          return { hidden: false, method: route.method, path: route.path, status: r.status(), body, location: r.headers().location, observations };
        },
        async see(s) {
          const a = actionOf(x, s), out: Observation[] = [], command = adapter.commands[a.command];
          for (const reloaded of [false, true]) {
            const prefix = reloaded ? 'после обновления страницы: ' : '';
            const check = async (name: string, expected: unknown, read: () => Promise<unknown>) => {
              let actual: unknown, ok = false;
              for (const until = Date.now() + limit; ; await new Promise(r => setTimeout(r, 50))) {
                try { actual = await read(); } catch (e) { actual = first(e); }
                if ((ok = same(actual, expected)) || Date.now() > until) break;
              }
              out.push({ expectation: `${prefix}${name}`, source: 'ui', status: ok ? 'passed' : 'failed', ...(ok ? {} : { expected, actual: actual ?? null }) });
            };
            try {
              if (reloaded) await page.reload();
              await command.see(page, a, check as any, reloaded);
            } catch (e) { out.push({ expectation: `${prefix}экран`, source: 'ui', status: 'failed', expected: 'открыт', actual: first(e) }); }
            if (out.some(o => o.status === 'failed')) break;   // снимок — с тем, что не совпало
          }
          out.push({ expectation: 'ошибок на странице нет', source: 'ui', status: crashes.length ? 'failed' : 'passed', ...(crashes.length && { expected: [], actual: [...crashes] }) });
          return out;
        },
        async shot(step) {
          if (!reportDir || new URL(page.url()).origin !== new URL(base).origin) return;   // страницу провайдера не снимаем
          const rel = join('ui', `${x.id.replace(/[^\p{L}\d-]+/gu, '_')}-${step}.png`);
          mkdirSync(join(reportDir, 'ui'), { recursive: true });
          try { await page.screenshot({ path: join(reportDir, rel), fullPage: true }); return rel; } catch { return; }
        },
        close: () => context.close(),
      };
      return session;
    },
    close: () => browser.close(),
  };
}
