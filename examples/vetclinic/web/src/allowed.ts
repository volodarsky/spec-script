// Кнопки экранов — из allowed ответа сервиса. Имя команды — из каталога операций: переименовали в модели — экран не соберётся.
import type { OperationId } from './api/zz_operations'

type Command<A extends string> = OperationId extends infer K ? (K extends `${A}.${infer C}` ? C : never) : never

/** Можно ли сейчас выполнить команду агрегата: can<'Invoice'>(счёт, 'Pay'). */
export const can = <A extends string>(record: { allowed: readonly string[] }, command: Command<A>) => record.allowed.includes(command)
