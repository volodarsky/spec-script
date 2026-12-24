// Экраны регистратуры для `specscript e2e --ui web/e2e/scenarios.ts`: как действие сценария делают за стойкой и что
// после него видно. Данные и ожидания — из spec/*.scenarios.yaml, тексты — из модели (zz_labels.ts).
import type { Locator, Page } from '@playwright/test'
import type { UiAction, UiAdapter } from '@specdev/specscript/e2e-ui'
import { commandLabel, enumLabel, errorTitle } from '../src/api/zz_labels.ts'
import { rub } from '../src/format.ts'

const text = async (page: Page, css: string) => (await page.locator(css).first().innerText()).replace(/\s+/g, ' ').trim()
const plain = (s = '') => s.replace(/\s+/g, ' ')
const inClinic = (a: UiAction) => a.given.Clinic?.some(c => c.receptionistIds?.includes(a.actor))
const offers = async (select: Locator, value: string) => (await select.locator(`option[value="${value}"]`).count()) > 0
const problem = (page: Page) => () => text(page, '.problem')

// момент сценария — в поля даты и времени по Москве
function local(moment: string) {
  const [day, time] = new Date(moment).toLocaleString('sv-SE', { timeZone: 'Europe/Moscow' }).split(' ')
  return { day, time: time.slice(0, 5) }
}

const confirmButton = (page: Page) => page.getByRole('button', { name: commandLabel('Confirm') })
async function openAppointment(page: Page, a: UiAction) {
  await page.goto(`/#/appointment/${a.target}`)
  await page.locator('h2 .status').waitFor()
}

const payButton = (page: Page) => page.locator('tbody tr').first().getByRole('button', { name: commandLabel('Pay') })
async function openInvoices(page: Page) {
  await page.goto('/#/invoices')
  await page.getByText(/Неоплаченных счетов нет|Принять оплату/).first().waitFor()
}

export default {
  dist: '../dist',
  env: dist => ({ VET_WEB_DIR: dist }),
  timezoneId: 'Europe/Moscow',
  roles: ['Receptionist'],
  unfit: a => (inClinic(a) ? undefined : 'за стойку входит только регистратор филиала из given'),
  given: a => [{ type: 'Staff', id: a.actor!, status: 'Active', data: { name: 'Смирнова Ольга', position: 'Receptionist' } }],

  async open(page, a, signIn) {
    await page.goto('/')
    // приостановленных филиалов в списке нет: за их стойку не войти
    if (!a.given.Clinic.some(c => c.status === 'Open')) return 'hidden'
    if (signIn) {
      await page.getByRole('link', { name: 'Войти через Keycloak' }).click()
      await signIn()
      await page.getByRole('button', { name: 'За стойку' }).click()
    } else {
      await page.getByLabel('Табельный номер').fill(a.actor!)
      await page.getByRole('button', { name: 'Войти' }).click()
    }
    await page.getByRole('button', { name: 'Выйти' }).waitFor()
  },

  commands: {
    Pay: {
      async offered(page) {
        await openInvoices(page)
        return (await payButton(page).count()) > 0
      },
      async act(page, a) {
        await openInvoices(page)
        const pay = payButton(page)
        if (!(await pay.count())) return 'hidden'
        await pay.click()
        const form = page.locator('tr.sub')
        if (!(await offers(form.locator('select'), a.args.method))) return 'hidden' // страховка — не здесь
        await form.locator('select').selectOption(a.args.method)
        await form.getByLabel('сумма, ₽').fill(String(a.args.amount / 100))
        await form.getByRole('button', { name: 'Принять оплату' }).click()
      },
      async see(page, a, check, reloaded) {
        if (a.error) {
          if (!reloaded) await check('сообщение об отказе', plain(errorTitle(a.error)), problem(page))
          return
        }
        const want = a.then.states.Invoice[0]
        if (want.status === 'Paid') {
          await check('счёт ушёл из неоплаченных', 1, () => page.getByText('Неоплаченных счетов нет.').count())
          return
        }
        await check('статус', enumLabel('InvoiceStatus', want.status), () => text(page, 'tbody tr .status'))
        if (want.paid !== undefined) await check('оплачено', plain(rub(want.paid)), () => text(page, 'tbody tr td:nth-child(5)'))
        if (want.remaining !== undefined) await check('остаток', plain(rub(want.remaining)), () => text(page, 'tbody tr td:nth-child(6)'))
      },
    },
    Book: {
      async act(page, a) {
        const at = local(a.args.startsAt)
        await page.goto(`/#/book?owner=${a.args.ownerId}&pet=${a.args.petId}`)
        // в списках — только живые питомцы и врачи филиала; пока списки не загружены, об отсутствии судить нельзя
        await page.locator('form[aria-busy="false"]').waitFor()
        for (const [label, id] of [['Питомец', a.args.petId], ['Врач', a.args.vetId]] as const) {
          if (!(await offers(page.getByLabel(label), id))) return 'hidden'
          await page.getByLabel(label).selectOption(id)
        }
        await page.getByLabel('Дата').fill(at.day)
        await page.getByLabel('Время').fill(at.time)
        await page.getByLabel('Причина').fill(a.args.reason)
        // пустую причину не отправит браузер: поле обязательное
        if (!(await page.locator('form').evaluate(f => (f as HTMLFormElement).checkValidity()))) return 'hidden'
        await page.getByRole('button', { name: 'Записать' }).click()
      },
      async see(page, a, check, reloaded) {
        if (a.error) {
          if (!reloaded) await check('сообщение об отказе', plain(errorTitle(a.error)), problem(page))
          return
        }
        await check('статус', enumLabel('AppointmentStatus', a.then.created[0].data.status), () => text(page, 'h2 .status'))
        await check('причина', 1, () => page.locator('dd', { hasText: a.args.reason }).count())
      },
    },
    Confirm: {
      async offered(page, a) {
        await openAppointment(page, a)
        return (await confirmButton(page).count()) > 0
      },
      async act(page, a) {
        await openAppointment(page, a)
        const button = confirmButton(page)
        if (!(await button.count())) return 'hidden'
        await button.click()
      },
      async see(page, a, check) {
        if (!a.error) await check('статус', enumLabel('AppointmentStatus', a.then.states.Appointment[0].status), () => text(page, 'h2 .status'))
      },
    },
  },
} satisfies UiAdapter<Page>
