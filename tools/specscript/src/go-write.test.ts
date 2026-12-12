// node --test src/go-write.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { goImports } from './go-write.ts';

const known = { context: 'context', strings: 'strings', domain: 'm/domain', specrt: 'specdev/specscript/specrt' };
const own = ['m', 'specdev/specscript'];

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
