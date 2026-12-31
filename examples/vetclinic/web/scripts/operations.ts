// Что открыто роли и чем вызывается — из каталога операций модели (права на записи проверяет сервис).
//   npm run operations -- Vet
import { operationDetails, type OperationInput } from '../src/api/zz_operation_details'

const role = process.argv[2]
const open = Object.entries(operationDetails).filter(([, o]) => o.public && (!role || o.actors.includes(role)))
if (!open.length) {
  console.error(`у роли «${role}» нет открытых операций; роли: ${[...new Set(Object.values(operationDetails).flatMap(o => o.actors))].sort().join(', ')}`)
  process.exit(1)
}
const how = (i: OperationInput) => (i.kind === 'http' ? `${i.method} ${i.path}` : i.kind === 'event' ? `сообщение ${i.topic}` : i.kind === 'timer' ? 'по сроку' : `из ${i.from}`)
for (const [id, o] of open) {
  const own = Object.entries(o.params).filter(([, p]) => p.source !== 'client' && p.source !== 'file').map(([name, p]) => `${name}: ${p.source}`)
  console.log([id.padEnd(34), (o.label ?? '').padEnd(34), o.inputs.map(how).join('; '), ...(own.length ? [`(не из запроса — ${own.join(', ')})`] : [])].join(' ').trimEnd())
}
