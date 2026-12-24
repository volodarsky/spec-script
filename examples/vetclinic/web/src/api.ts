// API сервиса — сгенерированный клиент (api/zz_*.ts, npm run gen в корне примера); здесь — только кто вызывает.
import { createApi } from './api/zz_api'
import { apiHooks } from './api/zz_hooks'
import { desk } from './session'

export const api = createApi({
  // за стойкой — роль «администратор регистратуры»; номер — табельный (в продакшене участника знает сессия входа)
  headers: (): Record<string, string> => {
    const d = desk()
    return d?.session ? { 'X-Actor-Role': 'Receptionist' } : d ? { 'X-Actor': 'Receptionist', 'X-Actor-Id': d.staffId } : { 'X-Actor': 'Receptionist' }
  },
})

export const hooks = apiHooks(api)
