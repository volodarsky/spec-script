// Кто работает за стойкой: сотрудник (табельный номер) и филиал. Вход Keycloak (сессия в cookie) — сервис сам знает
// участника; в разработке (демо в памяти, VET_DEV_HEADERS) — заголовки X-Actor / X-Actor-Id от выбранного здесь.
export interface Desk {
  staffId: string
  clinicId: string
  /** вошли через Keycloak: участника знает сессия сервиса */
  session?: boolean
}

const KEY = 'vetclinic.desk'

export function loadDesk(): Desk | undefined {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Desk | null
    return v?.staffId && v.clinicId ? v : undefined
  } catch {
    return undefined
  }
}

export function saveDesk(d: Desk | undefined) {
  try {
    if (d) localStorage.setItem(KEY, JSON.stringify(d))
    else localStorage.removeItem(KEY)
  } catch {
    /* хранилище недоступно — вход до перезагрузки */
  }
}

let current = loadDesk()
export const desk = () => current
export function setDesk(d: Desk | undefined) {
  current = d
  saveDesk(d)
}

// Вход через сервис (api.auth, схема staff): маршруты — /auth/* под корнем API.
const AUTH = '/api/v1/auth'
export const SIGN_IN = `${AUTH}/staff/login?return=/`

/** Кто вошёл по сессии; 'none' — вход через Keycloak есть, но сессии нет; 'off' — такого входа у сервиса нет (разработка). */
export async function whoami(): Promise<{ id: string } | 'none' | 'off'> {
  const me = await fetch(`${AUTH}/me`)
  if (me.ok && me.headers.get('Content-Type')?.includes('json')) return { id: ((await me.json()) as { id: string }).id }
  if (me.status === 403) throw new Error('у вашей учётной записи нет доступа к регистратуре')
  // callback без кода отвечает 400, только если вход у сервиса включён
  return (await fetch(`${AUTH}/staff/callback`)).status === 400 ? 'none' : 'off'
}

/** Выход: сессия сервиса, затем — у провайдера, иначе следующий за стойкой войдёт под прежним участником. */
export async function signOut() {
  const r = await fetch(`${AUTH}/logout`, { method: 'POST' })
  const { logoutUrl } = (await r.json()) as { logoutUrl?: string }
  if (logoutUrl) location.href = logoutUrl
}
