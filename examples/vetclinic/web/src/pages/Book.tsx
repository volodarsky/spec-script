import { useState } from 'react'
import { hooks } from '../api'
import { moment, shiftDay, today } from '../format'
import { go } from '../router'
import { Card, Loading, Problem } from '../ui'
import { useClinicVets } from './vets'

/** Записать на приём: питомец владельца, врач филиала, дата и время, причина. Правила (время в будущем, врач свободен) — на сервисе. */
export function Book({ clinicId, ownerId, petId }: { clinicId: string; ownerId: string; petId?: string }) {
  const owner = hooks.useGetOwner(ownerId)
  const pets = hooks.usePetsOfOwner({ ownerId })
  const { vets, loading } = useClinicVets(clinicId)
  const book = hooks.useBook({ onSuccess: a => go(`appointment/${a.id}`) })
  const [pet, setPet] = useState(petId ?? '')
  const [vet, setVet] = useState('')
  const [day, setDay] = useState(shiftDay(today(), 1))
  const [time, setTime] = useState('10:00')
  const [reason, setReason] = useState('')
  if (owner.isPending) return <Loading what="владелец" />
  const alive = pets.data?.items.filter(p => p.status === 'Alive') ?? []
  const petChosen = pet || alive[0]?.id || '', vetChosen = vet || vets[0]?.id || ''
  return (
    <Card title={<>Запись на приём · {owner.data?.name}</>}>
      <form className="grid" aria-busy={pets.isPending || loading} onSubmit={e => {
        e.preventDefault()
        book.mutate({ body: { clinicId, ownerId, petId: petChosen, vetId: vetChosen, startsAt: moment(day, time), reason } })
      }}>
        <label>Питомец<select value={petChosen} onChange={e => setPet(e.target.value)}>{alive.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label>Врач<select value={vetChosen} onChange={e => setVet(e.target.value)}>{vets.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}</select></label>
        <label>Дата<input type="date" value={day} min={today()} onChange={e => setDay(e.target.value)} required /></label>
        <label>Время<input type="time" value={time} step={900} onChange={e => setTime(e.target.value)} required /></label>
        <label className="wide">Причина<input value={reason} onChange={e => setReason(e.target.value)} placeholder="плановый осмотр" required /></label>
        <button disabled={book.isPending || !petChosen || !vetChosen}>Записать</button>
      </form>
      <Problem error={owner.error ?? pets.error ?? book.error} />
    </Card>
  )
}
