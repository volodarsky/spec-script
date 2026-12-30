import { hooks } from '../api'
import { fieldLabel } from '../api/zz_labels'
import { when } from '../format'
import { href } from '../router'
import { Card, Loading, Problem, Status } from '../ui'

/** Будущие записи на дни, в которые филиал закрыт. Сами они не отменяются: регистратура звонит владельцу и переносит. */
export function ClosedDays({ clinicId }: { clinicId: string }) {
  const q = hooks.useAppointmentsOnClosedDays({ clinicId })
  return (
    <Card title="Записи на закрытые дни">
      <Problem error={q.error} />
      {q.isPending && <Loading />}
      {q.data && !q.data.items.length && <p className="muted">Переносить нечего.</p>}
      {!!q.data?.items.length && (
        <table>
          <thead>
            <tr>{(['startsAt', 'petName', 'vetName', 'ownerPhone', 'status'] as const).map(f => <th key={f}>{fieldLabel('AppointmentSlot', f)}</th>)}</tr>
          </thead>
          <tbody>
            {q.data.items.map(s => (
              <tr key={s.id}>
                <td><a href={href(`appointment/${s.id}`)}>{when(s.startsAt)}</a></td>
                <td>{s.petName}</td>
                <td>{s.vetName}</td>
                <td>{s.ownerPhone}</td>
                <td><Status type="AppointmentStatus" value={s.status} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  )
}
