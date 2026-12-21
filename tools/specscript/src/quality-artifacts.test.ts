import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkSql, inspectPage } from './quality-artifacts.ts';
import { checkAsyncapi, checkExamples, checkOpenapi, type Issue } from './quality-contracts.ts';
import { apiReader } from './reading/reader.ts';

const vet = (file: string) => readFileSync(new URL('../../../examples/vetclinic/' + file, import.meta.url), 'utf8');
function collect() {
  const issues: Parameters<Issue>[] = [];
  const issue: Issue = (...args) => { issues.push(args); };
  return { issues, issue };
}

test('quality SQL: схема, psql с подстановками, синтаксическая ошибка после кириллицы и пустая схема', async () => {
  const { issues, issue } = collect();
  await checkSql(vet('go/pg/zz_schema.sql'), false, issue);
  await checkSql(String.raw`SELECT format('GRANT USAGE ON SCHEMA %I TO %I', current_schema(), :'app_role') \gexec
GRANT SELECT ON abc TO :"app_role";`, true, issue);
  assert.equal(issues.length, 0, JSON.stringify(issues));
  await checkSql('-- схема\nCREATE TABLE t(id int);\nBAD SQL;', false, issue);
  await checkSql('-- пусто', false, issue);
  assert.deepEqual(issues.map(([r, , l, c]) => [r, l, c]), [['syntax', 3, 1], ['empty', undefined, undefined]]);
});

test('quality OpenAPI: ссылки, параметры пути, ответы и повтор operationId', () => {
  const { issues, issue } = collect();
  const api = JSON.parse(vet('go/api/zz_openapi.json'));
  checkOpenapi(api, issue);
  assert.equal(issues.length, 0, JSON.stringify(issues));
  const op = Object.values<any>(Object.values<any>(api.paths)[0])[0];
  api.paths['/bad/{id}'] = { get: { operationId: op.operationId, responses: {}, requestBody: { $ref: '#/unknown' } } };
  checkOpenapi(api, issue);
  assert.deepEqual(issues.map(i => i[0]), ['reference', 'operation-id', 'responses', 'path']);
});

test('quality: type и enum согласованы для null в OpenAPI и AsyncAPI', () => {
  for (const [file, check] of [['go/api/zz_openapi.json', checkOpenapi], ['go/kafka/zz_asyncapi.json', checkAsyncapi]] as const) {
    const { issue, issues } = collect();
    const api = JSON.parse(vet(file));
    const schema = { type: ['string', 'null'], enum: ['Mail', 'Sms', null] };
    api.components.schemas.Test = { type: 'object', properties: { channel: schema } };
    check(api, issue);
    assert.deepEqual(issues, []);
    schema.enum.pop();
    check(api, issue);
    assert.equal(issues.length, 1);
    assert.equal(issues[0][0], 'enum-null');
    assert.match(issues[0][1], /Test\/properties\/channel/);
  }
});

test('quality AsyncAPI: сообщение другого канала и неверное содержимое конверта', () => {
  const { issues, issue } = collect();
  const api = JSON.parse(vet('go/kafka/zz_asyncapi.json'));
  checkAsyncapi(api, issue);
  assert.equal(issues.length, 0, JSON.stringify(issues));
  const [a, b] = Object.values<any>(api.operations);
  a.messages[0] = b.messages[0];
  Object.values<any>(api.components.messages)[0].payload.allOf[1].properties.type.const = 'Wrong';
  checkAsyncapi(api, issue);
  assert.deepEqual(issues.map(i => i[0]).sort(), ['channel', 'channel', 'envelope', 'unused']);
});

test('quality HTML: подписи, id и названия схем в первоначальном DOM', () => {
  const { issues, issue } = collect();
  inspectPage('<html lang="ru"><title>Тест</title><main><label for="q">Поиск</label><input id="q"></main>', 'index.html', issue);
  assert.equal(issues.length, 0, JSON.stringify(issues));
  inspectPage('<input id="a"><img id="a"><svg role="img"></svg>', 'index.html', issue);
  assert.deepEqual(issues.map(i => i[0]).sort(), ['alt', 'control', 'duplicate-id', 'lang', 'main', 'svg-name', 'title']);
});

test('quality HTTP: сверка готовых карточек с OpenAPI, вложенные массивы, маски, точный int64 и параметры', () => {
  const { issues, issue } = collect();
  const api = JSON.parse(vet('go/api/zz_openapi.json'));
  const { cards } = inspectPage(vet('out/html/api.html'), 'out/html/api.html', issue);
  checkExamples(api, cards, issue);
  assert.equal(issues.length, 0, JSON.stringify(issues));
  const phone = cards.get('op-register')![1];
  phone.text = JSON.stringify({ ...JSON.parse(phone.text), phone: 'string' });
  checkExamples(api, cards, issue);
  assert.match(issues[0][1], /register requestBody.*phone/);
  const decimal = { type: 'string', format: 'int64-decimal' };
  const doc = { paths: { '/a': { get: { operationId: 'find', parameters: [{ in: 'query', name: 'a', required: true, schema: decimal }],
    responses: { '200': { content: { 'application/json': { schema: decimal } } } } } } } };
  const html = apiReader(doc, { aggregates: {} }, new Map()).body;
  const blocks = inspectPage(html, 'api.html', () => {}).cards;
  const { issues: next, issue: add } = collect();
  checkExamples(doc, blocks, add);
  assert.equal(next.length, 0, JSON.stringify(next));
  const [request, result] = blocks.get('op-find')!;
  request.text = 'GET /a?a=01';
  result.text = '"9223372036854775808"';
  checkExamples(doc, blocks, add);
  assert.deepEqual(next.map(x => x[0]), ['parameter', 'example']);
});

test('quality HTTP: обычный int64 не теряет точность в URL и JSON', () => {
  const integer = { type: 'integer', format: 'int64' };
  const schema = { type: 'array', items: integer };
  const doc = { paths: { '/items': { get: { operationId: 'items',
    parameters: [{ in: 'query', name: 'min', required: true, schema: integer }],
    responses: { '200': { content: { 'application/json': { schema } } } },
  } } } };
  const check = (min: string, rows: string) => {
    const { issue, issues } = collect();
    checkExamples(doc, new Map([['op-items', [
      { text: 'GET /items?min=' + min }, { text: rows }, { text: 'OpenAPI' },
    ]]]), issue);
    return issues.map(x => x[0]);
  };
  assert.deepEqual(check('-9007199254740991', '[0,9007199254740991]'), []);
  assert.deepEqual(check('9007199254740993', '[0,-9007199254740992]'), ['parameter', 'example']);
});
