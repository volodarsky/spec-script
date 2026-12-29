import { useState, type ChangeEvent } from 'react'
import { api, hooks } from '../api'
import { etagOf } from '../api/zz_api'
import { commandLabel, fieldLabel } from '../api/zz_labels'
import { hm } from '../format'
import { Loading, Problem } from '../ui'

/**
 * Согласие на операцию в идущем приёме: приложить скан, заменить, открыть. Можно ли — решает сервис (allowed приёма):
 * после отметки об операции кнопки нет.
 */
export function Consent({ appointmentId, petId }: { appointmentId: string; petId: string }) {
  const visits = hooks.useVisitsOfPet({ petId })
  const id = visits.data?.items.find(v => v.appointmentId === appointmentId)?.id
  const visit = hooks.useGetVisit(id ?? '', { enabled: !!id })
  const attach = hooks.useAttachConsent()
  // ключ — на выбранный файл: «Повторить» после обрыва связи не приложит его второй раз
  const [picked, setPicked] = useState<{ file: File; key: string }>()
  const [openError, setOpenError] = useState<unknown>()
  if (visits.error) return <Problem error={visits.error} />
  if (visits.isPending) return <Loading what="приём" />
  if (!id) return null
  if (visit.error) return <Problem error={visit.error} />
  const v = visit.data
  if (!v) return <Loading what="приём" />

  const send = (p: { file: File; key: string }) => {
    setPicked(p)
    attach.mutate({ id, body: { file: p.file, fileName: p.file.name }, ifMatch: etagOf(v), idempotencyKey: p.key }, { onSuccess: () => setPicked(undefined) })
  }
  const pick = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (file) send({ file, key: crypto.randomUUID() })
  }
  const open = async (fileId: string, name: string) => {
    setOpenError(undefined)
    try {
      const url = URL.createObjectURL(await api.openVisitFile(id, fileId))
      const a = document.createElement('a')
      a.href = url
      a.download = name
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch (e) {
      setOpenError(e)
    }
  }
  const { consent } = v
  return (
    <section className="commands" aria-label={fieldLabel('Visit', 'consent')}>
      <h3>{fieldLabel('Visit', 'consent')}</h3>
      <div className="inline">
        {consent
          ? <button className="ghost" onClick={() => void open(consent.fileId, consent.fileName)}>{consent.fileName}</button>
          : <span className="muted">скана нет</span>}
        {consent && <span className="muted small">приложен в {hm(consent.addedAt)}</span>}
        {v.allowed.includes('AttachConsent') && (
          <label className="button">
            {attach.isPending ? 'Отправляется…' : consent ? 'Заменить скан' : commandLabel('AttachConsent')}
            <input type="file" hidden accept="application/pdf,image/jpeg,image/png" disabled={attach.isPending} onChange={pick} />
          </label>
        )}
        {attach.error && picked && <button className="ghost" onClick={() => send(picked)}>Повторить</button>}
      </div>
      <Problem error={attach.error ?? openError} />
    </section>
  )
}
