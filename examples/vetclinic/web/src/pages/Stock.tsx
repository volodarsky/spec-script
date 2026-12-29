import { useState } from 'react'
import { hooks } from '../api'
import { commandLabel, fieldLabel } from '../api/zz_labels'
import { dayShort, hundredths, quantity, rub } from '../format'
import { Card, Loading, Problem } from '../ui'

/** Склад филиала: остатки годных препаратов и приход партии. Просроченное списывает управляющий — не регистратура. */
export function Stock({ clinicId }: { clinicId: string }) {
  const left = hooks.useDrugsLeft({ clinicId })
  return (
    <>
      <Card title="Склад">
        <Problem error={left.error} />
        {left.isPending && <Loading />}
        {left.data && !left.data.items.length && <p className="muted">Препаратов нет — примите первую партию.</p>}
        {!!left.data?.items.length && (
          <table>
            <thead>
              <tr>{(['title', 'left', 'expiresOn', 'price'] as const).map(f => <th key={f}>{fieldLabel('DrugLeft', f)}</th>)}</tr>
            </thead>
            <tbody>
              {left.data.items.map(d => (
                <tr key={d.stockId}>
                  <td>{d.title}</td>
                  <td>{quantity(d.left)} {d.unit}</td>
                  <td>{d.expiresOn ? dayShort(d.expiresOn) : '—'}</td>
                  <td>{rub(d.price)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      <Receive clinicId={clinicId} />
    </>
  )
}

function Receive({ clinicId }: { clinicId: string }) {
  const drugs = hooks.useDrugList()
  const [drugCode, setDrug] = useState(''), [number, setNumber] = useState(''), [expiresOn, setExpires] = useState(''), [amount, setAmount] = useState('')
  const receive = hooks.useReceiveDrug({ onSuccess: () => { setNumber(''); setExpires(''); setAmount('') } })
  const count = hundredths(amount)
  const label = (f: 'number' | 'expiresOn') => fieldLabel('DrugBatch', f)
  return (
    <Card title={commandLabel('ReceiveDrug')}>
      <form className="grid" onSubmit={e => {
        e.preventDefault()
        if (count !== undefined) receive.mutate({ id: clinicId, body: { drugCode, number, expiresOn, quantity: count } })
      }}>
        <label>{fieldLabel('DrugBatch', 'drugCode')}
          <select value={drugCode} onChange={e => setDrug(e.target.value)} required>
            <option value="" />
            {drugs.data?.items.map(d => <option key={d.id} value={d.id}>{d.title}, {d.unit}</option>)}
          </select>
        </label>
        <label>{label('number')}<input value={number} onChange={e => setNumber(e.target.value)} required /></label>
        <label>{label('expiresOn')}<input type="date" value={expiresOn} onChange={e => setExpires(e.target.value)} required /></label>
        <label>количество<input value={amount} onChange={e => setAmount(e.target.value)} inputMode="decimal" placeholder="2,5" required /></label>
        <button disabled={receive.isPending || count === undefined}>{commandLabel('ReceiveDrug')}</button>
      </form>
      <Problem error={drugs.error ?? receive.error} />
    </Card>
  )
}
