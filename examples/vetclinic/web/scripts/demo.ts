// Демо-данные веб-кабинета через API (тот же сгенерированный клиент, что у экранов): филиал, персонал, прейскурант,
// владельцы с питомцами, записи на сегодня и завтра, завершённый приём со счётом к оплате.
// Сервис — демо в памяти (go run ./cmd/vetclinic-dev): участник — заголовки X-Actor / X-Actor-Id.
//   npm run demo                      # API на http://127.0.0.1:8080
//   VET_API=http://host:port npm run demo
import { createApi, type Api } from '../src/api/zz_api'

const base = (process.env.VET_API ?? 'http://127.0.0.1:8080') + '/api/v1'
const as = (role: string, id?: string): Api => createApi({ baseUrl: base, headers: () => ({ 'X-Actor': role, ...(id ? { 'X-Actor-Id': id } : {}) }) })
const admin = as('Admin', '9000'), desk = as('Receptionist', '1003')

// время в Москве: «сегодня» и час вперёд, круглый
const msk = (d: Date) => new Date(d.getTime() + 3 * 3600_000).toISOString()
const day = (shift: number) => msk(new Date(Date.now() + shift * 86400_000)).slice(0, 10)
const at = (date: string, hh: number, mm = 0) => `${date}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00+03:00`
const nowHour = Number(msk(new Date()).slice(11, 13))

const clinic = await admin.openClinic({ code: 'msk_center', name: 'Центральный', address: 'Москва, ул. Лесная, 1', phone: '+74950000001', opensAt: 540, closesAt: 1260 })
// календарь: демо живёт в ближайших днях, но может застать конец года
for (const year of new Set([day(0), day(40)].map(d => d.slice(0, 4)))) await admin.planYear('network', { year, holidays: [], shortDays: [], movedWorkdays: [] })
const staff = [
  { employeeId: '1001', name: 'Иванова Анна', position: 'Vet' as const },
  { employeeId: '1002', name: 'Петров Олег', position: 'Vet' as const },
  { employeeId: '1003', name: 'Смирнова Ольга', position: 'Receptionist' as const },
  { employeeId: '1004', name: 'Кузнецов Игорь', position: 'Manager' as const },
]
for (const s of staff) {
  await admin.hire(s)
  await admin.assignStaff(clinic.id, { staffId: s.employeeId })
}
for (const [i, p] of [['exam', 'Осмотр', 150000], ['vaccine', 'Вакцинация', 120000], ['xray', 'Рентген', 320000], ['blood', 'Анализ крови', 90000]].entries())
  await admin.createPriceItem({ code: p[0] as string, title: p[1] as string, sortOrder: i + 1, price: p[2] as number, ...(p[0] === 'blood' && { labTest: true }) })

// склад: две партии мелоксикама и одна кетамина
await admin.createDrug({ code: 'meloxicam', title: 'Мелоксикам', sortOrder: 1, unit: 'мл', price: 12000 })
await admin.createDrug({ code: 'ketamine', title: 'Кетамин', sortOrder: 2, unit: 'мл', price: 35000 })
for (const [drugCode, number, days, quantity] of [['meloxicam', 'M-1', 20, 300], ['meloxicam', 'M-2', 200, 1000], ['ketamine', 'K-1', 90, 550]] as const)
  await desk.receiveDrug(clinic.id, { drugCode, number, expiresOn: day(days), quantity })

const owners = [
  { name: 'Иванова Мария', phone: '+79160000001', pets: [{ name: 'Рекс', species: 'Dog' as const, sex: 'Male' as const }, { name: 'Мурка', species: 'Cat' as const, sex: 'Female' as const }] },
  { name: 'Иванов Пётр', phone: '+79160000002', pets: [{ name: 'Барсик', species: 'Cat' as const, sex: 'Male' as const }] },
  { name: 'Петрова Анна', phone: '+79160000011', pets: [{ name: 'Кеша', species: 'Bird' as const, sex: 'Male' as const }] },
  { name: 'Сидоров Алексей', phone: '+79160000021', pets: [{ name: 'Шарик', species: 'Dog' as const, sex: 'Male' as const }] },
]
const pets: { id: string; ownerId: string; name: string }[] = []
for (const o of owners) {
  const owner = await desk.register({ name: o.name, phone: o.phone })
  for (const p of o.pets) {
    const pet = await desk.addPet(owner.id, p)
    if ('species' in pet) pets.push({ id: pet.id, ownerId: owner.id, name: pet.name })
  }
}

// записи: сегодня — с ближайшего часа, завтра — с утра; часть — заявки владельцев (ждут подтверждения)
// вечером «сегодня» уже не записать — первый день демо завтра
const d0 = nowHour >= 19 ? 1 : 0
const today = day(d0), tomorrow = day(d0 + 1), start = d0 ? 9 : Math.max(nowHour + 1, 9)
const plan = [
  { pet: 0, vet: '1001', date: today, h: start, reason: 'плановый осмотр', confirm: true },
  { pet: 2, vet: '1001', date: today, h: start, m: 30, reason: 'вакцинация', confirm: false },
  { pet: 3, vet: '1002', date: today, h: start + 1, reason: 'кашель', confirm: true },
  { pet: 1, vet: '1002', date: tomorrow, h: 10, reason: 'стрижка когтей', confirm: false },
  { pet: 4, vet: '1001', date: tomorrow, h: 11, reason: 'хромает', confirm: true },
]
for (const a of plan) {
  const p = pets[a.pet]
  const body = { clinicId: clinic.id, petId: p.id, ownerId: p.ownerId, vetId: a.vet, startsAt: at(a.date, a.h, a.m ?? 0), reason: a.reason }
  // регистратура записывает сразу подтверждённой; заявку из приложения подаёт владелец — её подтверждает регистратура
  if (a.confirm) await desk.book(body)
  else await as('Owner', p.ownerId).request(body)
}

// день с записью стал праздником: запись остаётся, регистратура её переносит
const kesha = pets[3], holiday = day(d0 + 30)
await desk.book({ clinicId: clinic.id, petId: kesha.id, ownerId: kesha.ownerId, vetId: '1002', startsAt: at(holiday, 12), reason: 'осмотр крыла' })
await admin.setDay('network', { day: holiday, kind: 'Holiday' })

// пришёл без записи — приём, осмотр, услуги, завершение: счёт к оплате
const walk = await desk.walkIn({ clinicId: clinic.id, petId: pets[0].id, ownerId: pets[0].ownerId, vetId: '1002', reason: 'порезал лапу' })
const vet = as('Vet', '1002')
const started = await vet.startVisit(walk.id)
const visitId = 'appointmentId' in started ? started.id : started.visitId ?? ''   // 201 — созданный приём
await vet.recordExam(visitId, { examination: 'порез подушечки лапы, обработан' })
await vet.addService(visitId, { serviceCode: 'exam' })
await vet.addService(visitId, { serviceCode: 'xray' })
await vet.giveDrug(visitId, { stockId: `${clinic.id}:meloxicam`, quantity: 400 })
await vet.complete(visitId)

// второй питомец пришёл на операцию: приём идёт, согласие ещё не приложено
await admin.createPriceItem({ code: 'neutering', title: 'Стерилизация', sortOrder: 5, price: 900000, needsConsent: true })
const surgery = await desk.walkIn({ clinicId: clinic.id, petId: pets[1].id, ownerId: pets[1].ownerId, vetId: '1002', reason: 'стерилизация' })
const operation = await vet.startVisit(surgery.id)
// и сдаёт кровь: направление ждёт отправки — лаборатории у демо нет
await vet.orderLabTest('appointmentId' in operation ? operation.id : operation.visitId ?? '', { serviceCode: 'blood' })

console.log(`расписание: ${today} и ${tomorrow}`)
console.log(`демо: филиал ${clinic.name}, сотрудников ${staff.length}, владельцев ${owners.length}, питомцев ${pets.length}, записей ${plan.length + 3}; вход — табельный номер 1003`)
