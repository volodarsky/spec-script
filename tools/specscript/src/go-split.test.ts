// node --test src/go-split.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitDomain, splitByAggregate, mergeGo } from './go-split.ts';

// пакет domain из двух агрегатов: B вызывает команду A (invokes) — вызов должен пойти через s.In (без цикла импортов)
const files = {
  'domain/zz_types.go': `package domain\n\n// A — агрегат.\ntype A struct {\n\tID string\n}\n\ntype B struct {\n\tID string\n}\n`,
  'domain/zz_ports.go': `package domain\n\ntype Service struct {\n\tuow UnitOfWork\n}\n\nfunc NewService(uow UnitOfWork, ids specrt.IDs, fx Effects) *Service {\n\treturn &Service{uow: uow}\n}\n\nfunc (s *Service) now() string { return "" }\n`,
  'domain/zz_a.go': `package domain\n\nfunc checkA(x *A) error {\n\treturn nil\n}\n\n// Ping — команда A.\nfunc (s *Service) Ping(ctx context.Context) error {\n\treturn s.ping(ctx)\n}\n\nfunc (s *Service) ping(ctx context.Context) error {\n\t_ = s.now()\n\treturn checkA(nil)\n}\n`,
  'domain/zz_b.go': `package domain\n\nfunc (s *Service) Poke(ctx context.Context) error {\n\treturn s.ping(ctx)\n}\n`,
  'domain/zz_memstore.go': `package domain\n\ntype memA struct{}\n`,
  'api/zz_http.go': `package api\n`,
};
const out = splitDomain(files, { mod: 'm', aggs: ['A', 'B'], dicts: [], plural: s => s + 's', views: {} });

test('раскладка: типы и проверки — core, команды — пакет агрегата, хранилище в памяти и чужие файлы — на месте', () => {
  assert.ok(out['domain/core/zz_types.go'].includes('type A struct'));
  assert.ok(out['domain/core/zz_a.go'].includes('func CheckA('), 'проверка, нужная снаружи core, — с заглавной');
  assert.ok(out['domain/a/zz_commands.go'].includes('func (s *AService) Ping('));
  assert.ok(out['domain/b/zz_commands.go'].includes('func (s *BService) Poke('));
  assert.equal(out['domain/zz_memstore.go'], files['domain/zz_memstore.go']);
  assert.equal(out['api/zz_http.go'], files['api/zz_http.go']);
});

test('вызов команды другого агрегата — через s.In (Internal), в своём пакете — напрямую', () => {
  assert.ok(out['domain/b/zz_commands.go'].includes('s.In.PingTx(ctx)'));
  assert.ok(out['domain/a/zz_commands.go'].includes('return s.PingTx(ctx)'));
  assert.ok(out['domain/core/zz_internal.go'].includes('PingTx(ctx context.Context) error'));
});

test('при раскладке строковые данные, теги и комментарии не меняются и не создают межпакетных вызовов', () => {
  const literal = 'return "s.clock \\"s.now()\\" s.ping(" + `s.fx` // s.ids';
  const parts = splitDomain({
    ...files,
    'domain/zz_b.go': `package domain\n\ntype BData struct {\n\tX string \`json:"s.uow"\`\n}\n\nfunc (s *Service) Title() string {\n\t_ = s.clock\n\t${literal}\n}\n`,
  }, { mod: 'm', aggs: ['A', 'B'], dicts: [], plural: s => s + 's', views: {} });
  assert.ok(parts['domain/b/zz_commands.go'].includes(literal));
  assert.match(parts['domain/b/zz_commands.go'], /_ = s\.Clock/);
  assert.ok(parts['domain/core/zz_b.go'].includes('`json:"s.uow"`'));
  assert.doesNotMatch(parts['domain/core/zz_internal.go'], /PingTx/);
});

test('Base: поля и служебные методы — с заглавной; domain — Service и псевдонимы', () => {
  assert.ok(out['domain/core/zz_ports.go'].includes('type Base struct'));
  assert.ok(out['domain/core/zz_ports.go'].includes('func (s *Base) NowMoment()'));
  assert.ok(out['domain/a/zz_commands.go'].includes('s.NowMoment()'));
  assert.ok(out['domain/zz_service.go'].includes('b.In = s'));
  assert.ok(out['domain/zz_aliases.go'].includes('type A = core.A'));
  assert.ok(!out['domain/zz_aliases.go'].includes('core.Service'));
});

test('файл пакета по агрегатам: объявление — по имени агрегата, команды или представления; общее — в исходном файле', () => {
  const ir = { aggregates: { Case: { commands: { CloseCase: {} }, views: { Registry: {} } }, CaseType: { dictionary: {}, commands: {} } } };
  const parts = splitByAggregate(`package pg\n\nimport (\n\t"context"\n)\n\ntype caseRepo struct{}\n\nfunc (r caseRepo) Registry() {}\n\ntype caseTypeRepo struct{}\n\nfunc openDB() {}\n`, { file: 'zz_store.go', ir });
  assert.ok(parts['zz_case.go'].includes('func (r caseRepo) Registry()'));
  assert.ok(parts['zz_dictionaries.go'].includes('type caseTypeRepo'));
  assert.ok(parts['zz_store.go'].includes('func openDB()'));
  assert.ok(mergeGo(parts['zz_case.go'], parts['zz_store.go']).includes('func openDB()'));
});
