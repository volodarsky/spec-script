import { useState } from 'react'
import { api, hooks } from '../api'
import { fieldLabel } from '../api/zz_labels'
import { saveFile, when } from '../format'
import { Problem, Status } from '../ui'

const TITLE = 'Анализы приёма'
const WAITS = ['Waiting', 'Unclear', 'Accepted', 'Receiving']

/**
 * Анализы приёма во внешней лаборатории: что с направлением и готовый результат. Направляет, отправляет снова и отменяет
 * врач — у регистратуры этих команд нет.
 */
export function Lab({ appointmentId, petId }: { appointmentId: string; petId: string }) {
  const visits = hooks.useVisitsOfPet({ petId })
  const visitId = visits.data?.items.find(v => v.appointmentId === appointmentId)?.id
  const orders = hooks.useLabOrdersOfVisit({ visitId: visitId ?? '' }, {
    enabled: !!visitId,
    // пока лаборатория не ответила, экран обновляется сам
    refetchInterval: q => q.state.data?.items.some(o => WAITS.includes(o.status)) ? 10_000 : false,
  })
  const services = hooks.usePriceItemList({ enabled: !!orders.data?.items.length })
  const [error, setError] = useState<unknown>()
  const open = async (id: string, fileId: string, name: string) => {
    setError(undefined)
    try {
      saveFile(await api.openLabOrderFile(id, fileId), name)
    } catch (e) {
      setError(e)
    }
  }
  if (orders.error) return <Problem error={orders.error} />
  if (!orders.data?.items.length) return null
  return (
    <section className="commands" aria-label={TITLE}>
      <h3>{TITLE}</h3>
      {orders.data.items.map(o => (
        <div className="inline" key={o.id} data-order={o.id}>
          <span>{services.data?.items.find(s => s.id === o.serviceCode)?.title ?? o.serviceCode}</span>
          <Status type="LabOrderStatus" value={o.status} />
          <span className="muted small">{fieldLabel('LabOrder', 'submittedAt')} {when(o.submittedAt)}</span>
          {o.rejectReason && <span>{o.rejectReason}</span>}
          {o.result && <button className="ghost" onClick={() => void open(o.id, o.result!.fileId, o.result!.fileName)}>{o.result.fileName}</button>}
        </div>
      ))}
      <Problem error={error} />
    </section>
  )
}
