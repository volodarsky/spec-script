const TZ = 'Europe/Moscow'
const time = new Intl.DateTimeFormat('ru-RU', { timeZone: TZ, hour: '2-digit', minute: '2-digit' })
const dateTime = new Intl.DateTimeFormat('ru-RU', { timeZone: TZ, day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
const dayName = new Intl.DateTimeFormat('ru-RU', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' })

/** 10:30 по Москве */
export const hm = (moment: string) => time.format(new Date(moment))
/** 10 декабря, 10:30 */
export const when = (moment: string) => dateTime.format(new Date(moment))
/** среда, 10 декабря */
export const dayTitle = (day: string) => dayName.format(new Date(`${day}T12:00:00+03:00`))
/** сегодня по Москве: ГГГГ-ММ-ДД */
export const today = () => new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10)
export const shiftDay = (day: string, n: number) => new Date(new Date(`${day}T12:00:00Z`).getTime() + n * 86400_000).toISOString().slice(0, 10)
/** момент из даты и времени по Москве */
export const moment = (day: string, hhmm: string) => `${day}T${hhmm}:00+03:00`
/** копейки -> «1 500,00 ₽» */
export const rub = (kop: number) => (kop / 100).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ₽'

/** сотые доли -> «2,5» */
export const quantity = (hundredths: number) => (hundredths / 100).toLocaleString('ru-RU', { maximumFractionDigits: 2 })
/** «2,5» -> сотые доли; не число или точнее сотых — undefined */
export function hundredths(text: string): number | undefined {
  const m = /^(\d{1,9})(?:[.,](\d{1,2}))?$/.exec(text.trim())
  return m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0')) : undefined
}
/** 2027-03-31 -> «31.03.2027» */
export const dayShort = (day: string) => day.split('-').reverse().join('.')

/** Сохранить полученный файл под его именем. */
export function saveFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
