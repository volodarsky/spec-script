import { useState } from 'react'
import { can } from '../allowed'
import { hooks } from '../api'
import { etagOf, type AppointmentView } from '../api/zz_api'
import { commandLabel, aggregateLabel } from '../api/zz_labels'
import { hm, moment, when } from '../format'
import { href } from '../router'
import { Card, Field, Loading, Problem, Status } from '../ui'
import { Consent } from './Consent'
import { Lab } from './Lab'
import { useClinicVets } from './vets'

/**
 * Карточка записи. Кнопки — из allowed ответа сервиса (роль, статус, правила без параметров): экран не повторяет
 * правил модели. Команды с параметрами (отменить, перенести) — формой; проверки параметров — на сервисе.
 */
export function Appointment({ id, clinicId }: { id: string; clinicId: string }) {
  const q = hooks.useGetAppointment(id)
  const a = q.data
  const pet = hooks.useGetPet(a?.petId ?? '', { enabled: !!a })
  const owner = hooks.useGetOwner(a?.ownerId ?? '', { enabled: !!a })
  const vet = hooks.useGetStaff(a?.vetId ?? '', { enabled: !!a })
  if (q.isPending) return <Loading what="запись" />
  if (!a) return <Problem error={q.error} />
  return (
    <Card title={<>{aggregateLabel('Appointment')} {a.number} <Status type="AppointmentStatus" value={a.status} /></>}>
      <dl className="fields">
        <Field model="Appointment" name="startsAt">{when(a.startsAt)}</Field>
        <Field model="Appointment" name="petId">{pet.data?.name}</Field>
        <Field model="Appointment" name="ownerId">
          {owner.data && <a href={href(`owner/${owner.data.id}`)}>{owner.data.name}, {owner.data.phone}</a>}
        </Field>
        <Field model="Appointment" name="vetId">{vet.data?.name}</Field>
        <Field model="Appointment" name="reason">{a.reason}</Field>
        {a.checkedInAt && <Field model="Appointment" name="checkedInAt">{hm(a.checkedInAt)}</Field>}
        {a.cancelReason && <Field model="Appointment" name="cancelReason">{a.cancelReason}</Field>}
      </dl>
      {a.checkedInAt && <Consent appointmentId={a.id} petId={a.petId} />}
      {a.checkedInAt && <Lab appointmentId={a.id} petId={a.petId} />}
      <Actions a={a} clinicId={clinicId} />
    </Card>
  )
}

function Actions({ a, clinicId }: { a: AppointmentView; clinicId: string }) {
  const confirm = hooks.useConfirm(), checkIn = hooks.useCheckIn(), cancel = hooks.useCancel(), reschedule = hooks.useReschedule()
  const [open, setOpen] = useState<'Cancel' | 'Reschedule'>()
  const [reason, setReason] = useState('')
  const [day, setDay] = useState(new Date(a.startsAt).toLocaleDateString('sv-SE', { timeZone: 'Europe/Moscow' }))
  const [time, setTime] = useState(hm(a.startsAt))
  const [vetId, setVetId] = useState(a.vetId)
  const { vets } = useClinicVets(clinicId)
  const ifMatch = etagOf(a)
  const errors = [confirm.error, checkIn.error, cancel.error, reschedule.error].filter(Boolean)
  const busy = [confirm, checkIn, cancel, reschedule].some(m => m.isPending)
  if (!a.allowed.length) return <p className="muted">Действий нет: {a.status === 'CheckedIn' ? 'питомец на приёме' : a.status === 'Completed' ? 'запись завершена' : 'запись закрыта'}.</p>
  return (
    <div className="commands">
      <div className="buttons">
        {can<'Appointment'>(a, 'Confirm') && (
          <button disabled={busy} onClick={() => confirm.mutate({ id: a.id, ifMatch })}>{commandLabel('Confirm')}</button>
        )}
        {can<'Appointment'>(a, 'CheckIn') && (
          <button disabled={busy} onClick={() => checkIn.mutate({ id: a.id, ifMatch })}>{commandLabel('CheckIn')}</button>
        )}
        {can<'Appointment'>(a, 'Reschedule') && (
          <button className="ghost" onClick={() => setOpen(open === 'Reschedule' ? undefined : 'Reschedule')}>{commandLabel('Reschedule')}</button>
        )}
        {can<'Appointment'>(a, 'Cancel') && (
          <button className="danger ghost" onClick={() => setOpen(open === 'Cancel' ? undefined : 'Cancel')}>{commandLabel('Cancel')}</button>
        )}
      </div>
      {open === 'Cancel' && (
        <form className="inline" onSubmit={e => { e.preventDefault(); cancel.mutate({ id: a.id, body: { reason }, ifMatch }, { onSuccess: () => setOpen(undefined) }) }}>
          <input placeholder="Причина отмены" value={reason} onChange={e => setReason(e.target.value)} autoFocus />
          <button className="danger" disabled={busy}>Отменить запись</button>
        </form>
      )}
      {open === 'Reschedule' && (
        <form className="inline" onSubmit={e => { e.preventDefault(); reschedule.mutate({ id: a.id, body: { startsAt: moment(day, time), vetId }, ifMatch }, { onSuccess: () => setOpen(undefined) }) }}>
          <input type="date" value={day} onChange={e => setDay(e.target.value)} />
          <input type="time" value={time} onChange={e => setTime(e.target.value)} step={900} />
          <select value={vetId} onChange={e => setVetId(e.target.value)}>
            {vets.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
          <button disabled={busy}>Перенести</button>
        </form>
      )}
      {errors.map((e, i) => <Problem key={i} error={e} />)}
    </div>
  )
}
