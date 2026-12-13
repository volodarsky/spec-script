// node --test src/go-write.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderGo } from './go-write.ts';
import { splitByAggregate } from './go-split.ts';
import type { IR } from './lib.ts';

const known = { context: 'context', strings: 'strings', domain: 'm/domain', specrt: 'specdev/specscript/specrt' };
const own = ['m', 'specdev/specscript'];
const goImports = (body: string, known: Record<string, string>, own: string[]) => renderGo({ x: body }, { known, own }).x;

test('имя пакета внутри данных не добавляет неиспользуемый импорт', () => {
  const body = 'package x\n\nvar message = "context.Background()" + `domain.Note`\n';
  assert.equal(goImports(body, known, own), body);
});

test('блок собирается по употреблению; стандартная библиотека — первой группой; комментарии не в счёт', () => {
  const out = goImports(`package x\n\n// пакета domain.\nfunc f(ctx context.Context) { _ = specrt.Moment }\n`, known, own);
  assert.equal(out, `package x\n\nimport (\n\t"context"\n\n\t"specdev/specscript/specrt"\n)\n\n// пакета domain.\nfunc f(ctx context.Context) { _ = specrt.Moment }\n`);
});

test('явный блок: лишнее убирается, псевдоним и «_» остаются; модуль проекта без точки — не стандартная библиотека', () => {
  const out = goImports(`package x\n\nimport (\n\t"context"\n\t"time"\n\tp "github.com/jackc/pgx/v5"\n\t_ "embed"\n\t"m/domain"\n)\n\nvar _ = p.Identifier{}\nvar _ domain.A\n`, {}, own);
  assert.equal(out, `package x\n\nimport (\n\t_ "embed"\n\n\t"m/domain"\n\tp "github.com/jackc/pgx/v5"\n)\n\nvar _ = p.Identifier{}\nvar _ domain.A\n`);
});

test('одноимённые получатель, параметр и локальная переменная не требуют импорта; область видимости ограничена', () => {
  const local = `package x

func length(strings *Text) int { return strings.Len() }
func (context Text) f() { _ = context.Value }
func g() { domain := Text{}; _ = domain.A }
`;
  const out = renderGo({ local, both: local + 'func h() { _ = strings.TrimSpace("x") }\n' }, { known });
  assert.doesNotMatch(out.local, /import/);
  assert.match(out.both, /import \(\n\t"strings"\n\)/);
});

test('раскладка pg: метод и тип вместе, импорты по объявлениям, текст литерала не становится объявлением', () => {
  const ir = { aggregates: { Case: { commands: {}, views: { Registry: {} } }, CaseType: { dictionary: {}, commands: {}, views: {} } } } as unknown as IR;
  const literal = '`строка\nfunc NotCode() {\n}\nimport (\n\t"domain"\n)\n//go:embed fake\n`';
  const out = renderGo({
    'zz_store.go': `package pg\n\nimport (\n\t"context"\n)\n\n// Запрос.\nfunc (r caseRepo) Registry(ctx context.Context) string { return ${literal} }\n\nfunc openDB() {}\n`,
    'zz_rows.go': 'package pg\n\ntype caseRepo struct{ X domain.Case }\n\ntype caseTypeRepo struct{}\n',
  }, { known, own, split: splitByAggregate(ir, ['zz_store.go', 'zz_rows.go']) });
  assert.ok(out['zz_case.go'].includes(literal));
  assert.match(out['zz_case.go'], /"context"\n\n\t"m\/domain"/);
  assert.match(out['zz_case.go'], /type caseRepo/);
  assert.doesNotMatch(out['zz_case.go'], /_ "embed"/);
  assert.equal(out['zz_store.go'], 'package pg\n\nfunc openDB() {}\n');
  assert.equal(out['zz_dictionaries.go'], 'package pg\n\ntype caseTypeRepo struct{}\n');
});
