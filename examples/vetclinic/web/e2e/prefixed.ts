// Те же экраны за прокси, который добавляет к API свой префикс (apiPrefix адаптера): страница зовёт /edge/api/…, сервис знает /api/….
// Прогон — scripts/e2e.sh --ui инструментов. В настоящем проекте префикс уже зашит в сборку, здесь его ставит обёртка fetch.
import type { Page } from '@playwright/test'
import type { UiAdapter } from '@specdev/specscript/e2e-ui'
import screens from './scenarios.ts'

export default {
  ...screens,
  apiPrefix: '/edge',
  timeout: 10_000,
  async open(page, a, signIn) {
    await page.addInitScript(() => {
      const plain = window.fetch
      window.fetch = (input, init) => plain(typeof input === 'string' && input.startsWith('/api/') ? `/edge${input}` : input, init)
    })
    return screens.open(page, a, signIn)
  },
} satisfies UiAdapter<Page>
