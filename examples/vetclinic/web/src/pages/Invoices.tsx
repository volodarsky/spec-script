import { useState } from 'react'
import { can } from '../allowed'
import { hooks } from '../api'
import { etagOf, type InvoiceView } from '../api/zz_api'
import { commandLabel, enumLabels } from '../api/zz_labels'
import { rub, when } from '../format'
import { Card, Loading, Problem, Status } from '../ui'

/** Счета филиала к оплате (выставлены или оплачены частично): приём оплаты наличными или картой. */
export function Invoices({ clinicId }: { clinicId: string }) {
  const q = hooks.useUnpaidInvoices({ clinicId })
  return (
    <Card title="Счета к оплате">
      <Problem error={q.error} />
      {q.isPending && <Loading />}
      {q.data && !q.data.items.length && <p className="muted">Неоплаченных счетов нет.</p>}
      <table className="table">
        <thead>
          <tr><th>Счёт</th><th>Питомец</th><th>Выставлен</th><th className="num">Сумма</th><th className="num">Оплачено</th><th className="num">К оплате</th><th>Статус</th><th /></tr>
        </thead>
        <tbody>{q.data?.items.map(i => <Row key={i.id} i={i} />)}</tbody>
      </table>
    </Card>
  )
}

function Row({ i }: { i: InvoiceView }) {
  const pet = hooks.useGetPet(i.petId)
  const pay = hooks.usePay()
  const [open, setOpen] = useState(false)
  const [method, setMethod] = useState<'Cash' | 'Card'>('Card')
  const [amount, setAmount] = useState(String(i.remaining / 100))
  const [key, setKey] = useState('')   // одна открытая форма — одна оплата, сколько бы раз её ни отправили
  return (
    <>
      <tr>
        <td>{i.number}<div className="muted small">{i.lines.map(l => l.title).join(', ')}</div></td>
        <td>{pet.data?.name}</td>
        <td>{when(i.issuedAt)}</td>
        <td className="num">{rub(i.total)}</td>
        <td className="num">{rub(i.paid)}</td>
        <td className="num strong">{rub(i.remaining)}</td>
        <td><Status type="InvoiceStatus" value={i.status} /></td>
        <td>{can<'Invoice'>(i, 'Pay') && <button onClick={() => { setAmount(String(i.remaining / 100)); setKey(crypto.randomUUID()); setOpen(!open) }}>{commandLabel('Pay')}</button>}</td>
      </tr>
      {open && (
        <tr className="sub">
          <td colSpan={8}>
            <form className="inline" onSubmit={e => {
              e.preventDefault()
              pay.mutate({ id: i.id, body: { method, amount: Math.round(Number(amount.replace(',', '.')) * 100) }, ifMatch: etagOf(i), idempotencyKey: key }, { onSuccess: () => setOpen(false) })
            }}>
              <select value={method} onChange={e => setMethod(e.target.value as 'Cash' | 'Card')}>
                {(['Card', 'Cash'] as const).map(m => <option key={m} value={m}>{enumLabels[`PaymentMethod.${m}`] ?? m}</option>)}
              </select>
              <input value={amount} onChange={e => setAmount(e.target.value)} inputMode="decimal" aria-label="сумма, ₽" /> ₽
              <button disabled={pay.isPending}>Принять оплату</button>
              <Problem error={pay.error} />
            </form>
          </td>
        </tr>
      )}
    </>
  )
}
