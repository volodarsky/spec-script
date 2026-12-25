// Настоящий вход в сетевом прогоне (e2e --auth oidc): Keycloak, свой realm на схему и прогон, учётная запись на участника.
// Участник сценария — роль и id; здесь они превращаются в токен, а нужная запись участника — в исходные данные.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { authSchemes, type AuthScheme, type Setting } from './http.ts';
import { EnvironmentError } from './e2e-plan.ts';
import { givenIds, instantiate, type Dict, type IR } from './lib.ts';
import { loadProfile } from './rel.ts';
import type { E2EScenario } from './e2e-plan.ts';

// кто нужен сценарию: схема, учётная запись, роли realm и запись участника, которой не хватает в given
export type Person = { key: string; scheme: string; id: string; role: string; claims: Record<string, string>; realmRoles: string[] };
export type Extra = { Type: string; ID: string; Status: string; Patch: Dict };
export type Cast = { people: Map<string, Person>; extras: Extra[] };   // people — по «роль|id» шага

const AUDIENCE = 'spec-e2e-api', CLIENT = 'spec-e2e-web';
const envOf = (s: Setting | undefined) => s && 'env' in s ? s.env : undefined;
const roleOf = (s: AuthScheme, v: string) => s.roles?.map?.[v] ?? v;

// значение для уникального поля записи участника: телефон остаётся телефоном
export const unique = (sample: unknown, n: number) => /^\+?\d{6,}$/.test(String(sample)) ? String(sample).slice(0, -5) + String(90000 + n % 10000) : `${sample}-${n}`;

export function castOf(ir: IR, schemes: AuthScheme[], x: E2EScenario): Cast | string {
  const given = (x.flow ?? x.steps[0].sc).given, people = new Map<string, Person>(), extras = new Map<string, Extra>();
  let n = 0;
  for (const s of x.steps) {
    const op: any = (s.sc as any).when ?? (s.sc as any).query ?? (s.sc as any).read, role: string = op.actor, id: string | undefined = op.as, key = `${role}|${id ?? ''}`;
    if (people.has(key) || !s.net) continue;
    if (!id) return `участник ${role} без id (as): токен всегда чей-то`;
    const scheme = schemes.find(y => y.kind === 'oidc' && y.possible.includes(role));
    if (!scheme) return `роль ${role} не даёт ни одна схема oidc`;
    if (scheme.roles?.claim && scheme.roles.claim !== 'realm_access.roles') return `схема ${scheme.name}: роли из ${scheme.roles.claim} — поддержан только realm_access.roles`;
    const type = scheme.view?.agg ?? scheme.participant, a = type ? ir.aggregates[type] : undefined;
    const at = type && given[type] ? givenIds(ir, given, type).indexOf(id) : -1;
    const own: Dict | undefined = at >= 0 ? instantiate(a!, given[type!][at][a!.stateField], given[type!][at]) : undefined;
    // роль — из токена или из поля записи участника
    const fromClaim = Object.entries(scheme.roles?.map ?? {}).filter(([, r]) => r === role).map(([v]) => v);
    const f: any = scheme.roles?.field && a?.fields[scheme.roles.field];
    const value = f && (f.values ?? f.of?.values ?? []).find((v: string) => roleOf(scheme, v) === role);
    let realmRoles: string[] = [];
    const patch: Dict = {};
    if (scheme.role !== role) {
      if (value !== undefined && (!own || [own[scheme.roles!.field!]].flat().some(v => roleOf(scheme, v) === role))) { if (!own) patch[scheme.roles!.field!] = f.type === 'list' ? [value] : value; }
      else if (scheme.roles?.claim && fromClaim.length) realmRoles = [fromClaim[0]];
      else return `запись ${type} ${id} в given не даёт роль ${role}`;
    }
    if (own && scheme.active && !scheme.active.includes(own[a!.stateField])) return `запись ${type} ${id} в given не действует: вход закрыт до операции`;
    // запись участника нужна, когда по ней ищут id или берут роль
    if (a && !own && (scheme.view || value !== undefined && !realmRoles.length)) {
      if (x.steps.some(y => y.sc.query && a.views?.[y.sc.query.view])) return `запрос читает ${type}, а входу нужна ещё одна такая запись`;
      const status = scheme.active?.[0] ?? a.initial!, sample = instantiate(a, status, {});
      for (const u of [...(a.unique ?? []).map(y => y.field), ...(scheme.view ? [scheme.view.param] : [])]) if (typeof sample[u] === 'string') patch[u] = unique(sample[u], ++n + Number(/\d+$/.exec(id)?.[0] ?? 0));
      extras.set(`${type}|${id}`, { Type: type!, ID: id, Status: status, Patch: patch });
    }
    const claim = scheme.id!.claim, record = own ?? { ...patch };
    const v = scheme.view ? record[scheme.view.param] : id;
    if (typeof v !== 'string') return `схема ${scheme.name}: у ${type} нет поля ${scheme.view?.param} для claim ${claim}`;
    people.set(key, { key: `${scheme.name}|${v}|${realmRoles.join()}`, scheme: scheme.name, id, role, claims: { [claim]: v }, realmRoles });
  }
  return { people, extras: [...extras.values()] };
}

export type Login = { token: (p: Person) => Promise<string>; foreign: (p: Person) => Promise<string>; browser: (p: Person, base: string, prefix: string) => Promise<Session>;
  fill: (p: Person, page: any, base: string) => Promise<void>;   // страница входа в браузере: пароль дальше этой функции не уходит
 
  env: (addr: string) => Record<string, string>; ready: (addr: string) => Promise<void>; close: () => Promise<void>; schemes: AuthScheme[] };
export type Session = { cookie: string; steps: string[] };

const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM'; } };

export async function keycloak(ir: IR, runId: string, prefix: string): Promise<Login> {
  const all = authSchemes(loadProfile(), ir) ?? [], schemes = all.filter(s => s.kind === 'oidc');
  if (!schemes.length) throw new EnvironmentError('--auth oidc: в api.auth нет схемы kind: oidc');
  for (const s of schemes) if (!envOf(s.issuer)) throw new EnvironmentError(`--auth oidc: api.auth.${s.name}.issuer записан адресом, а не env:ИМЯ — подменить провайдера нельзя`);
  const local = !process.env.SPEC_KEYCLOAK_URL;   // свой контейнер инструментов: только в нём убираем за убитыми прогонами
  const base = (process.env.SPEC_KEYCLOAK_URL || (() => {
    try { return execFileSync(join(process.env.SPEC_TOOLS!, 'scripts/keycloak.sh'), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(); }
    catch (e) { throw new EnvironmentError(`Keycloak не запущен: нужен Docker или SPEC_KEYCLOAK_URL (${String((e as any).stderr ?? (e as Error).message).trim()})`); }
  })()).replace(/\/$/, '');
  // пароли и секреты живут только в памяти прогона: в отчёт и журнал не попадают
  const secret = randomBytes(18).toString('base64url'), password = randomBytes(18).toString('base64url');
  const realm = (s: { name: string } | string) => `spec-e2e-${runId.replace(/_/g, '-')}-${typeof s === 'string' ? s : s.name}`;
  const call = async (what: string, url: string, init: RequestInit = {}) => {
    let r: Response;
    try { r = await fetch(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(20_000) }); }
    catch (e) { throw new EnvironmentError(`Keycloak: ${what}: ${(e as any).cause?.code ?? (e as Error).message}`); }
    return r;
  };
  const grant = async (r: string, form: Record<string, string>) => {
    const got = await call('токен', `${base}/realms/${r}/protocol/openid-connect/token`, { method: 'POST', body: new URLSearchParams(form) });
    const j: any = await got.json().catch(() => ({}));
    if (!j.access_token) throw new EnvironmentError(`Keycloak: токен не выдан (${got.status} ${j.error ?? ''})`);
    return j.access_token as string;
  };
  let adminToken = '', adminUntil = 0;
  const admin = async (method: string, path: string, body?: unknown, missing = false) => {
    if (Date.now() > adminUntil) {
      adminToken = await grant('master', { grant_type: 'password', client_id: 'admin-cli', username: process.env.SPEC_KEYCLOAK_ADMIN ?? 'admin', password: process.env.SPEC_KEYCLOAK_PASSWORD ?? 'admin' });
      adminUntil = Date.now() + 40_000;
    }
    const r = await call(`${method} ${path.replace(/^\/[^/]+/, '')}`, `${base}/admin/realms${path}`, { method, headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    if (r.status >= 300 && !(missing && r.status === 404)) throw new EnvironmentError(`Keycloak: ${method} ${path}: ${r.status}`);
    const text = await r.text();
    return { location: r.headers.get('location') ?? '', body: text ? JSON.parse(text) : undefined };
  };
  const made: string[] = [], users = new Map<string, Promise<string>>(), tokens = new Map<string, Promise<string>>(), clients = new Map<string, string>();
  const byName = (n: string) => schemes.find(s => s.name === n)!;
  const mapper = (name: string, claim: string) => ({ name, protocol: 'openid-connect', protocolMapper: 'oidc-usermodel-attribute-mapper', config: { 'user.attribute': `spec_${claim.replace(/\W/g, '_')}`, 'claim.name': claim, 'jsonType.label': 'String', 'id.token.claim': 'true', 'access.token.claim': 'true', 'userinfo.token.claim': 'true' } });

  const user = (p: Person) => {
    let u = users.get(p.key);
    if (!u) users.set(p.key, u = (async () => {
      const r = realm(p.scheme), username = `u${users.size}-${p.id.toLowerCase()}`;
      const { location } = await admin('POST', `/${r}/users`, { username, enabled: true, email: `${username}@example.invalid`, emailVerified: true, firstName: 'Участник', lastName: p.id,
        attributes: Object.fromEntries(Object.entries(p.claims).map(([k, v]) => [`spec_${k.replace(/\W/g, '_')}`, [v]])), credentials: [{ type: 'password', value: password, temporary: false }] });
      const id = location.slice(location.lastIndexOf('/') + 1);
      if (p.realmRoles.length) await admin('POST', `/${r}/users/${id}/role-mappings/realm`, await Promise.all(p.realmRoles.map(async x => (await admin('GET', `/${r}/roles/${encodeURIComponent(x)}`)).body)));
      return username;
    })());
    return u;
  };
  const tokenOf = async (p: Person, client: string) => grant(realm(p.scheme), { grant_type: 'password', client_id: client, client_secret: secret, username: await user(p), password, scope: 'openid' });

  await admin('GET', '/master');   // провайдер недоступен — сказать до сборки; на вход по заголовкам прогон не переходит
  // realm убитого прогона удалить было некому: имя содержит номер его процесса
  if (local) for (const { realm: r } of (await admin('GET', '?briefRepresentation=true')).body as { realm: string }[]) {
    const pid = /^spec-e2e-(\d+)-[0-9a-f]{8}-/.exec(r)?.[1];
    if (pid && !alive(Number(pid))) await admin('DELETE', `/${r}`, undefined, true);
  }

  return {
    schemes,
    // вход по заголовкам в этом прогоне выключен, даже если он включён в окружении разработчика
    env: addr => Object.fromEntries([...all.filter(s => s.kind === 'headers').map(s => [envOf(s.enabled), '']), ...schemes.flatMap(s => [[envOf(s.issuer), `${base}/realms/${realm(s)}`], [envOf(s.audience), AUDIENCE], [envOf(s.login?.clientId), CLIENT], [envOf(s.login?.clientSecret), secret],
      [envOf(s.login?.redirect), `http://${addr}${prefix}/auth/${s.name}/callback`]])].filter(([k]) => k) as [string, string][]),
    async ready(addr) {
      for (const s of schemes) {
        const r = realm(s);
        if (!made.includes(r)) {
          made.push(r);
          await admin('POST', '', { realm: r, enabled: true, accessTokenLifespan: 3600, sslRequired: 'none' });
          const { body } = await admin('GET', `/${r}/users/profile`);
          await admin('PUT', `/${r}/users/profile`, { ...body, unmanagedAttributePolicy: 'ENABLED' });
          // id участника даёт прогон: стандартные области провайдера не должны подставить своё значение того же claim
          for (const c of (await admin('GET', `/${r}/client-scopes`)).body as Dict[]) for (const m of c.protocolMappers ?? [])
            if (m.config?.['claim.name'] === s.id!.claim) await admin('DELETE', `/${r}/client-scopes/${c.id}/protocol-mappers/models/${m.id}`);
          for (const v of Object.keys(s.roles?.claim ? s.roles.map ?? {} : {})) await admin('POST', `/${r}/roles`, { name: v });
          const open = !s.login?.clientSecret;   // без секрета в профиле — публичный клиент, только PKCE
          const client = { publicClient: open, ...(open ? {} : { secret }), directAccessGrantsEnabled: true, standardFlowEnabled: true, defaultClientScopes: ['basic', 'roles'], optionalClientScopes: ['profile', 'email', 'phone'], protocolMappers: [mapper('id', s.id!.claim)] };
          const audience = { name: 'aud', protocol: 'openid-connect', protocolMapper: 'oidc-audience-mapper', config: { 'included.custom.audience': AUDIENCE, 'access.token.claim': 'true' } };
          const { location } = await admin('POST', `/${r}/clients`, { ...client, clientId: CLIENT, protocolMappers: [...client.protocolMappers, audience] });
          clients.set(r, location.slice(location.lastIndexOf('/') + 1));
          await admin('POST', `/${r}/clients`, { ...client, clientId: 'other' });   // чужое приложение того же провайдера: токен без нашей аудитории
        }
        const c = `/${r}/clients/${clients.get(r)}`;
        await admin('PUT', c, { ...(await admin('GET', c)).body, redirectUris: [`http://${addr}${prefix}/auth/${s.name}/callback`] });
      }
    },
    token(p) { let t = tokens.get(p.key); if (!t) tokens.set(p.key, t = tokenOf(p, CLIENT)); return t; },
    foreign: p => tokenOf(p, 'other'),
    async fill(p, page, at) {
      const form = page.locator('#kc-form-login');
      try { await form.waitFor(); } catch { throw new Error('страница входа Keycloak не открылась'); }
      await form.locator('#username').fill(await user(p));
      await form.locator('#password').fill(password);
      await form.locator('#kc-login').click();
      await page.waitForURL((u: URL) => u.origin === new URL(at).origin && !u.pathname.endsWith('/callback'));
    },
    // вход как в браузере: страница провайдера, форма, возврат с кодом, cookie сессии
    async browser(p, at, pre) {
      const steps: string[] = [], cookies = (r: Response) => r.headers.getSetCookie().filter(c => !/Max-Age=0/i.test(c)).map(c => c.split(';')[0]).join('; ');
      const need = (r: Response, what: string) => { const l = r.headers.get('location'); if (r.status !== 302 && r.status !== 303 || !l) throw new Error(`${what}: ожидался переход, получено ${r.status}`); steps.push(what); return l; };
      const login = await call('вход', `${at}${pre}/auth/${p.scheme}/login?return=/`), page = await call('страница входа', need(login, 'переход к провайдеру'));
      const form = /<form[^>]*id="kc-form-login"[^>]*action="([^"]+)"/.exec(await page.text())?.[1]?.replaceAll('&amp;', '&');
      if (!form) throw new Error(`нет формы входа Keycloak (${page.status})`);
      const sent = await call('форма входа', form, { method: 'POST', headers: { Cookie: cookies(page) }, body: new URLSearchParams({ username: await user(p), password }) });
      const back = await call('возврат', need(sent, 'вход у провайдера'), { headers: { Cookie: cookies(login) } });
      need(back, 'сессия сервиса');
      const cookie = back.headers.getSetCookie().map(c => c.split(';')[0]).find(c => c.startsWith(`${byName(p.scheme).login?.cookie ?? p.scheme + '_session'}=`));
      if (!cookie) throw new Error('сервис не поставил cookie сессии');
      return { cookie, steps };
    },
    async close() { for (const r of made.splice(0)) await admin('DELETE', `/${r}`, undefined, true); },
  };
}
