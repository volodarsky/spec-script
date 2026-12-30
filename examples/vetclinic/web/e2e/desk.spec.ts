import { expect, test, type Page } from '@playwright/test'

// Регистратор за стойкой: вход, поиск владельца, подтверждение заявки, запись на приём, отмена, оплата счёта.
// Тексты на экране — подписи из модели (zz_labels.ts): «подтверждена», «Подтвердить», «Принять оплату»…
test.describe.configure({ mode: 'serial' })

async function login(page: Page) {
  await page.goto('/')
  await page.getByLabel('Табельный номер').fill('1003')
  await page.getByRole('button', { name: 'Войти' }).click()
  await expect(page.getByText('Смирнова Ольга')).toBeVisible()
  await expect(page.getByText('Центральный · Москва, ул. Лесная, 1')).toBeVisible()
}

test('вход и расписание дня — по врачам', async ({ page }) => {
  await login(page)
  // первый день демо (вечером — завтра): листаем вперёд до дня, где принимают оба врача
  await expect(page.locator('.card h2')).toContainText('Расписание')
  for (let i = 0; i < 3 && (await page.locator('.vet').count()) < 2; i++) {
    await page.getByRole('button', { name: 'следующий день' }).click()
    await page.waitForLoadState('networkidle')
  }
  await expect(page.locator('.vet h3')).toHaveText(['Иванова Анна', 'Петров Олег'])
  await page.screenshot({ path: 'e2e/screens/schedule.png', fullPage: true })
})

test('поиск владельца по словам и карточка', async ({ page }) => {
  await login(page)
  await page.getByRole('link', { name: 'Владельцы' }).click()
  await page.getByPlaceholder('ФИО или телефон').fill('0001 ИВАНОВА')
  await expect(page.locator('.list a')).toHaveCount(1)
  await page.screenshot({ path: 'e2e/screens/owners.png', fullPage: true })
  await page.getByRole('link', { name: /Иванова Мария/ }).click()
  await expect(page.locator('.list .row', { hasText: 'Рекс' })).toBeVisible()
  await expect(page.locator('.list .row', { hasText: 'Мурка' })).toBeVisible()
  await page.screenshot({ path: 'e2e/screens/owner.png', fullPage: true })
})

test('заявку владельца подтверждают, другую запись отменяют с причиной', async ({ page }) => {
  await login(page)
  await page.goto('/#/owners?q=иванова мария')
  await page.getByRole('link', { name: /Иванова Мария/ }).click()
  await page.locator('.list a', { hasText: 'стрижка когтей' }).click()
  await expect(page.locator('h2 .status')).toHaveText('заявка')
  await page.getByRole('button', { name: 'Подтвердить' }).click()
  await expect(page.locator('h2 .status')).toHaveText('подтверждена')
  await page.screenshot({ path: 'e2e/screens/appointment.png', fullPage: true })
  await page.getByRole('button', { name: 'Отменить', exact: true }).click()
  await page.getByPlaceholder('Причина отмены').fill('владелец уезжает')
  await page.getByRole('button', { name: 'Отменить запись' }).click()
  await expect(page.locator('h2 .status')).toHaveText('отменена')
  await expect(page.getByText('владелец уезжает')).toBeVisible()
  await expect(page.getByText('Действий нет')).toBeVisible()
})

test('запись на приём из карточки владельца; время в прошлом — ошибка из модели', async ({ page }) => {
  await login(page)
  await page.goto('/#/owners?q=сидоров')
  await page.getByRole('link', { name: /Сидоров Алексей/ }).click()
  await page.getByRole('link', { name: 'Записать на приём' }).click()
  await page.getByLabel('Врач').selectOption({ label: 'Петров Олег' })
  await page.getByLabel('Причина').fill('прививка')
  // сегодня, но время уже прошло: прошлую дату не даст выбрать браузер, прошедшее время отклоняет сервис (StartsInPast)
  await page.getByLabel('Дата').fill(new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10))
  await page.getByLabel('Время').fill('00:15')
  await page.getByRole('button', { name: 'Записать' }).click()
  await expect(page.locator('.problem')).toHaveText('Время приёма уже прошло — выберите будущее время.')   // описание ошибки из модели
  await page.screenshot({ path: 'e2e/screens/book-error.png', fullPage: true })
  const day = new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10)
  await page.getByLabel('Дата').fill(day)
  await page.getByLabel('Время').fill('12:15')
  await page.getByRole('button', { name: 'Записать' }).click()
  await expect(page.locator('h2 .status')).toHaveText('подтверждена')
  await expect(page.getByText('Петров Олег')).toBeVisible()
  await expect(page.getByText('прививка')).toBeVisible()
})

test('оплата счёта частями: остаток, затем полностью', async ({ page }) => {
  await login(page)
  await page.getByRole('link', { name: /Счета к оплате/ }).click()
  const row = page.locator('tbody tr').first()
  await expect(row).toContainText('5 180,00 ₽')
  await expect(page.getByRole('link', { name: /Счета к оплате/ }).locator('.badge')).toHaveText('1')
  await page.screenshot({ path: 'e2e/screens/invoices.png', fullPage: true })
  await row.getByRole('button', { name: 'Принять оплату' }).click()
  await page.getByLabel('сумма, ₽').fill('1000')
  await page.locator('tr.sub').getByRole('button', { name: 'Принять оплату' }).click()
  await expect(row).toContainText('частично оплачен')
  await expect(row).toContainText('4 180,00 ₽')
  await row.getByRole('button', { name: 'Принять оплату' }).click()
  await page.locator('tr.sub').getByRole('button', { name: 'Принять оплату' }).click()
  await expect(page.getByText('Неоплаченных счетов нет.')).toBeVisible()
})

// Демо-сервис — в памяти, без хранилища файлов: приём настоящий, а ответы на передачу и выдачу файла подставлены.
// Сами маршруты с файлами проверяет go/impl/consent_test.go на Postgres.
test('согласие на операцию: обрыв, повтор с тем же ключом, замена и открытие', async ({ page }) => {
  await login(page)
  const keys: string[] = [], bodies: string[] = []
  let consent: object | null = null, started = false
  await page.route(/\/api\/v1\/visits\/[^/]+$/, async route => {
    const r = await route.fetch(), v = await r.json()
    await route.fulfill({ response: r, json: { ...v, consent, allowed: started ? [] : v.allowed } })
  })
  await page.route('**/attach-consent', async route => {
    keys.push(route.request().headers()['idempotency-key'])
    bodies.push(route.request().postDataBuffer()?.toString('utf8') ?? '')
    if (keys.length === 1) return route.fulfill({ status: 503, json: { error: 'Unavailable' } })
    consent = { fileId: `c${keys.length}`, fileName: `согласие ${keys.length}.pdf`, contentType: 'application/pdf', size: 10, addedAt: new Date().toISOString() }
    const r = await page.request.get(route.request().url().replace('/attach-consent', ''), { headers: { 'X-Actor': 'Receptionist', 'X-Actor-Id': '1003' } })
    await route.fulfill({ status: 200, json: { ...await r.json(), consent } })
  })
  await page.route('**/files/c3', route => route.fulfill({ status: 200, contentType: 'application/pdf', body: '%PDF-1.7 скан' }))

  await page.goto('/#/owners?q=иванова мария')
  await page.getByRole('link', { name: /Иванова Мария/ }).click()
  await page.locator('.list a', { hasText: 'стерилизация' }).click()
  const box = page.getByRole('region', { name: 'согласие на операцию' })
  await expect(box).toContainText('скана нет')
  await expect(box.getByText('Приложить согласие')).toBeVisible()
  const pdf = (name: string) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7 скан') })
  await box.locator('input[type=file]').setInputFiles(pdf('согласие.pdf'))
  await expect(box.locator('.problem')).toBeVisible()
  await box.getByRole('button', { name: 'Повторить' }).click()
  await expect(box.getByRole('button', { name: 'согласие 2.pdf' })).toBeVisible()
  await expect(box.locator('.problem')).toHaveCount(0)
  expect(keys[0]).toBeTruthy()
  expect(keys[1]).toBe(keys[0])
  expect(bodies[1]).toContain('%PDF-1.7 скан')
  await box.locator('input[type=file]').setInputFiles(pdf('исправленное.pdf'))
  const scan = box.getByRole('button', { name: 'согласие 3.pdf' })
  await expect(scan).toBeVisible()
  expect(keys[2]).not.toBe(keys[0])
  await page.screenshot({ path: 'e2e/screens/consent.png', fullPage: true })
  const saved = page.waitForEvent('download')
  await scan.click()
  expect((await saved).suggestedFilename()).toBe('согласие 3.pdf')
  started = true   // операцию отметили: сервис больше не предлагает замену
  await page.reload()
  await expect(scan).toBeVisible()
  await expect(box.locator('input[type=file]')).toHaveCount(0)
})

// Обмен с лабораторией проверяет go/impl/lab_test.go; здесь — что видит регистратура.
test('анализы приёма: статус направления, отказ с причиной, готовый результат', async ({ page }) => {
  await login(page)
  let patch: object = {}
  await page.route(/\/lab-orders-of-visit\b/, async route => {
    const r = await route.fetch(), v = await r.json()
    await route.fulfill({ response: r, json: { ...v, items: v.items.map((o: object) => ({ ...o, ...patch })) } })
  })
  await page.route('**/files/r1', route => route.fulfill({ status: 200, contentType: 'application/pdf', body: '%PDF-1.7 анализ' }))
  await page.goto('/#/owners?q=иванова мария')
  await page.getByRole('link', { name: /Иванова Мария/ }).click()
  await page.locator('.list a', { hasText: 'стерилизация' }).click()
  const box = page.getByRole('region', { name: 'Анализы приёма' })
  await expect(box).toContainText('Анализ крови')
  await expect(box).toContainText('ждёт отправки')
  await expect(box.getByRole('button')).toHaveCount(0)
  patch = { status: 'Rejected', rejectReason: 'мало материала' }
  await page.reload()
  await expect(box).toContainText('лаборатория отказала')
  await expect(box).toContainText('мало материала')
  patch = { status: 'Ready', result: { fileId: 'r1', fileName: 'кровь.pdf', contentType: 'application/pdf', size: 10, addedAt: new Date().toISOString() } }
  await page.reload()
  await expect(box).toContainText('результат готов')
  await page.screenshot({ path: 'e2e/screens/lab.png', fullPage: true })
  const saved = page.waitForEvent('download')
  await box.getByRole('button', { name: 'кровь.pdf' }).click()
  expect((await saved).suggestedFilename()).toBe('кровь.pdf')
})

test('склад: остатки со сроком, приход партии, повтор номера — ошибка из модели', async ({ page }) => {
  await login(page)
  await page.getByRole('link', { name: 'Склад' }).click()
  const row = page.locator('tbody tr', { hasText: 'Мелоксикам' })
  // приняли 3 и 10 мл, на приёме дали 4: первая партия ушла целиком
  await expect(row).toContainText('9 мл')
  const receive = async (number: string) => {
    await page.getByLabel('препарат').selectOption('meloxicam')
    await page.getByLabel('номер партии').fill(number)
    await page.getByLabel('годна до').fill(`${new Date().getFullYear() + 2}-03-31`)
    await page.getByLabel('количество').fill('2,5')
    await page.getByRole('button', { name: 'Принять партию' }).click()
  }
  await receive('M-3')
  await expect(row).toContainText('11,5 мл')
  await page.screenshot({ path: 'e2e/screens/stock.png', fullPage: true })
  await receive('M-3')
  await expect(page.getByRole('alert')).toContainText('Партия с этим номером уже принята')
  await expect(row).toContainText('11,5 мл')
})

test('закрытые дни: запись на праздник видна в списке, после переноса её там нет', async ({ page }) => {
  await login(page)
  await page.getByRole('link', { name: 'Закрытые дни' }).click()
  const row = page.locator('tbody tr', { hasText: 'Кеша' })
  await expect(row).toContainText('12:00')
  await expect(row).toContainText('подтверждена')
  await page.screenshot({ path: 'e2e/screens/closed-days.png', fullPage: true })
  await row.getByRole('link').click()
  await page.getByRole('button', { name: 'Перенести' }).click()
  const next = new Date(Date.now() + 33 * 86400_000).toISOString().slice(0, 10)
  await page.locator('input[type="date"]').fill(next)
  await page.getByRole('button', { name: 'Перенести' }).last().click()
  await page.getByRole('link', { name: 'Закрытые дни' }).click()
  await expect(page.getByText('Переносить нечего.')).toBeVisible()
})
