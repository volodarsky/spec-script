// Адаптер экранов проекта для `specscript e2e --ui <файл>`: как сделать на экране то, что описано в сценарии,
// и что после этого видно. Данные, часы, проверку базы и событий берёт на себя прогон. Описание — docs/e2e.md.
//   import type { UiAdapter } from '@specdev/specscript/e2e-ui'
//   export default { … } satisfies UiAdapter<Page>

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
  given: Record<string, Record<string, any>[]>
  then: Record<string, any>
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
