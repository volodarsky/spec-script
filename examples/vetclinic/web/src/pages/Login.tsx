import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '../api'
import { setDesk, SIGN_IN, whoami } from '../session'
import { Problem } from '../ui'

/** Вход за стойку. Участника даёт Keycloak (api.auth); где он не настроен (разработка) — табельный номер. Затем филиал. */
export function Login({ onDone }: { onDone: () => void }) {
  const clinics = useQuery({ queryKey: ['api', 'openClinics', 'login'], queryFn: ({ signal }) => api.openClinics({ signal }) })
  const who = useQuery({ queryKey: ['whoami'], queryFn: whoami, retry: false, staleTime: Infinity })
  const me = typeof who.data === 'object' ? who.data.id : undefined
  const [staffId, setStaffId] = useState('')
  const [clinicId, setClinicId] = useState('')
  const [error, setError] = useState<unknown>()
  const chosen = clinicId || clinics.data?.items[0]?.id || ''
  if (who.isPending) return null
  if (who.error || who.data === 'none')
    return (
      <main className="login">
        <div className="card">
          <h1>Регистратура</h1>
          {who.error && <div className="problem">{who.error.message}</div>}
          <a className="button" href={SIGN_IN}>Войти через Keycloak</a>
        </div>
      </main>
    )
  return (
    <main className="login">
      <form
        className="card"
        onSubmit={async e => {
          e.preventDefault()
          setError(undefined)
          try {
            const s = await api.getStaff(me ?? staffId.trim())
            const c = await api.getClinic(chosen)
            if (!c.receptionistIds.includes(s.id)) throw new Error('не в регистратуре филиала')
            setDesk({ staffId: s.id, clinicId: c.id, ...(me && { session: true }) })
            onDone()
          } catch (x) {
            setError(x)
          }
        }}
      >
        <h1>Регистратура</h1>
        {me ? <p>Вы вошли, табельный номер {me}.</p> : (
          <label>
            Табельный номер
            <input value={staffId} onChange={e => setStaffId(e.target.value)} inputMode="numeric" autoFocus required />
          </label>
        )}
        <label>
          Филиал
          <select value={chosen} onChange={e => setClinicId(e.target.value)}>
            {clinics.data?.items.map(c => (
              <option key={c.id} value={c.id}>
                {c.name} — {c.address}
              </option>
            ))}
          </select>
        </label>
        <Problem error={clinics.error} />
        {error instanceof Error && !(error as { status?: number }).status ? (
          <div className="problem">Сотрудник {error.message}</div>
        ) : (
          <Problem error={error} />
        )}
        <button type="submit" disabled={!(me ?? staffId) || !chosen}>
          {me ? 'За стойку' : 'Войти'}
        </button>
        {!me && <p className="muted">Демо: табельный номер 1003 (Смирнова Ольга).</p>}
      </form>
    </main>
  )
}
