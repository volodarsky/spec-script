import { useEffect, useState } from 'react'
import { hooks } from './api'
import { today } from './format'
import { Appointment } from './pages/Appointment'
import { Book } from './pages/Book'
import { ClosedDays } from './pages/ClosedDays'
import { Invoices } from './pages/Invoices'
import { Login } from './pages/Login'
import { Owner } from './pages/Owner'
import { Owners } from './pages/Owners'
import { Schedule } from './pages/Schedule'
import { Stock } from './pages/Stock'
import { go, href, useRoute } from './router'
import { desk, setDesk, signOut, whoami, type Desk } from './session'

export function App() {
  const [me, setMe] = useState<Desk | undefined>(desk())
  // сессия закончилась, пока вкладка была закрыта, — снова вход
  useEffect(() => {
    if (desk()?.session) whoami().then(w => { if (typeof w === 'string') { setDesk(undefined); setMe(undefined) } }, () => {})
  }, [])
  if (!me) return <Login onDone={() => { setMe(desk()); go('schedule') }} />
  return <Shell me={me} onLogout={() => { setDesk(undefined); setMe(undefined); if (me.session) void signOut() }} />
}

function Shell({ me, onLogout }: { me: Desk; onLogout: () => void }) {
  const route = useRoute()
  const [page, id] = route.path
  const clinic = hooks.useGetClinic(me.clinicId)
  const staff = hooks.useGetStaff(me.staffId)
  const unpaid = hooks.useUnpaidInvoicesCount({ clinicId: me.clinicId })
  const closed = hooks.useAppointmentsOnClosedDays({ clinicId: me.clinicId })
  const tab = (p: string, title: string, extra?: string) => (
    <a href={href(p)} className={page === p || (!page && p === 'schedule') ? 'active' : ''}>
      {title}
      {extra && <span className="badge">{extra}</span>}
    </a>
  )
  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <strong>Регистратура</strong>
          <span className="muted">{clinic.data ? `${clinic.data.name} · ${clinic.data.address}` : '…'}</span>
        </div>
        <nav>
          {tab('schedule', 'Расписание')}
          {tab('closed-days', 'Закрытые дни', closed.data?.items.length ? String(closed.data.items.length) : undefined)}
          {tab('owners', 'Владельцы')}
          {tab('stock', 'Склад')}
          {tab('invoices', 'Счета к оплате', unpaid.data?.count ? String(unpaid.data.count) : undefined)}
        </nav>
        <div className="me">
          <span>{staff.data?.name ?? me.staffId}</span>
          <button className="ghost" onClick={onLogout}>Выйти</button>
        </div>
      </header>
      <main>
        {(!page || page === 'schedule') && <Schedule clinicId={me.clinicId} day={route.query.get('day') ?? today()} />}
        {page === 'appointment' && id && <Appointment id={id} clinicId={me.clinicId} />}
        {page === 'closed-days' && <ClosedDays clinicId={me.clinicId} />}
        {page === 'owners' && <Owners q={route.query.get('q') ?? ''} />}
        {page === 'owner' && id && <Owner id={id} />}
        {page === 'book' && route.query.get('owner') && <Book clinicId={me.clinicId} ownerId={route.query.get('owner')!} petId={route.query.get('pet') ?? undefined} />}
        {page === 'stock' && <Stock clinicId={me.clinicId} />}
        {page === 'invoices' && <Invoices clinicId={me.clinicId} />}
      </main>
    </div>
  )
}
