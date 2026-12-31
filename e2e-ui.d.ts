// Адаптер экранов проекта для `specscript e2e --ui <файл>`: как сделать на экране то, что описано в сценарии,
// и что после этого видно. Данные, часы, проверку базы и событий берёт на себя прогон. Описание — docs/e2e.md.
//   import type { UiAdapter } from '@specdev/specscript/e2e-ui'
//   export default { … } satisfies UiAdapter<Page>

/** Запись: id, статус (под именем своего поля) и заданные поля. */
export type UiState = Record<string, any>

/** then сценария в разобранном виде. В YAML created — запись по видам, здесь — список. */
export interface UiThen {
  /** код отказа; остальных полей тогда нет */
  error?: string
  /** изменённые записи по видам: a.then.states.Invoice[0].status */
  states: Record<string, UiState[]>
  /** созданные записи по порядку; nth — какая по счёту своего вида, с нуля: a.then.created.find(c => c.type === 'Visit')?.data */
  created: { type: string; data: UiState; nth: number }[]
  events: { name: string; data?: Record<string, any> }[]
  /** уведомления по порядку; нет ключа — сценарий их не проверяет */
  notified?: { to: string; text: string; link?: string; key?: string }[]
  /** ключи снятых уведомлений */
  withdrawn?: string[]
  /** что осталось как до действия */
  unchanged?: { records: { type: string; id?: string; fields: string[] | 'all' }[]; others?: true }
}

/** Действие сценария: команда одного шага. */
export interface UiAction {
  scenario: string
  title: string
  command: string
  role: string
  /** id участника из `as` */
  actor?: string
  /** момент действия: часы сервера и браузера стоят на нём */
  at: string
  args: Record<string, any>
  /** id записи, над которой команда; у создания — нет */
  target?: string
  /** исходные записи по видам, как их видит прогон: образцы и наборы (use) уже раскрыты. a.given.Clinic?.[0].name */
  given: Record<string, UiState[]>
  /** ожидаемый итог — уже разобранный, а не в записи YAML. При ожидаемом отказе в нём только error */
  then: UiThen
  /** код ожидаемого отказа */
  error?: string
}

/** Запись, без которой экран не открыть, а в given её нет (например, сам сотрудник). В сверке с моделью не участвует. */
export interface UiRecord { type: string; id: string; status: string; data?: Record<string, any> }

/** Сравнить видимое с ожидаемым: read перечитывается, пока не совпадёт или не выйдет срок. */
export type UiCheck = (name: string, expected: string | number | boolean, read: () => Promise<string | number | boolean | null>) => Promise<void>

export interface UiCommand<Page> {
  /**
   * Предлагает ли экран действие над записью target: открыть её экран и сказать, видна ли кнопка. Прогон сверяет ответ
   * с allowed, который сервис отдаёт этому участнику. Нет offered — сверки нет.
   */
  offered?(page: Page, action: UiAction): Promise<boolean>
  /** Сделать действие. 'hidden' — экран его не предлагает: годится только там, где сценарий ждёт отказа. */
  act(page: Page, action: UiAction): Promise<void | 'hidden'>
  /** Что видно после действия; вызывается ещё раз после перезагрузки страницы (reloaded). */
  see(page: Page, action: UiAction, check: UiCheck, reloaded: boolean): Promise<void>
}

export interface UiAdapter<Page = any> {
  /** каталог собранных экранов — от файла адаптера */
  dist: string
  /** переменные, с которыми main проекта отдаёт эти экраны (--main) */
  env?(dist: string): Record<string, string>
  /**
   * С чем экраны зовут API сверх путей сервиса, например '/api', если у проекта этот префикс снимает прокси.
   * Прогон снимает его в браузере: отдельная сборка экранов не нужна.
   */
  apiPrefix?: string
  /** сколько ждать экран, запрос команды и каждую проверку see, мс; по умолчанию 7000 */
  timeout?: number
  /** чем открывать: по умолчанию установленный Chrome */
  channel?: string
  locale?: string
  timezoneId?: string
  /** роли, для которых есть экраны */
  roles: string[]
  /** причина, по которой сценарий на экране не повторить */
  unfit?(action: UiAction): string | undefined
  given?(action: UiAction): UiRecord[]
  /**
   * Открыть приложение и войти — один раз на сценарий; 'hidden' — войти нельзя, как и ждёт сценарий с отказом.
   * signIn есть с --auth oidc: перейти на страницу провайдера, вызвать signIn() — прогон сам введёт учётную запись
   * участника и дождётся возврата. Пароля адаптер не видит.
   */
  open(page: Page, action: UiAction, signIn?: () => Promise<void>): Promise<void | 'hidden'>
  commands: Record<string, UiCommand<Page>>
}
