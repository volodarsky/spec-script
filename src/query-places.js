// Место каждого запроса SQL (D3 плана 1.70): какая команда и какое место модели его порождают и где он в коде.
// Стек вызовов в момент запроса снимает подложенный сборке трассировщик pgx; что это за место, говорят сами строки
// сгенерированного Go: вызов хранилища и пометки @ref, @guard, @number рядом с ним. Узнать место не удалось — остаётся адрес в коде.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { siteAddresses } from './addresses.js';
import { goPlural, pascal } from './cel-go.js';
                                                   
import { domainPlan } from './go-plan.js';
                                   

                                                                    // file — от каталога go
                                                                    // от запроса наружу, только код проекта
                     
                                                                                                                                                         
                                                                                   
                                                                  
                                                                                    
                                            
                                                                         
  

const tracer = (module        ) => `package pg

import (
	"context"
	"os"
	"runtime"
	"strings"
	"sync"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type MeasuredFrame struct {
	File string \`json:"file"\`
	Line int    \`json:"line"\`
	Func string \`json:"func"\`
}
type MeasuredQuery struct {
	SQL    string          \`json:"sql"\`
	Frames []MeasuredFrame \`json:"frames"\`
}

var measured struct {
	sync.Mutex
	on   bool
	list []MeasuredQuery
}

type measureTracer struct{}

func (measureTracer) TraceQueryStart(ctx context.Context, _ *pgx.Conn, d pgx.TraceQueryStartData) context.Context {
	measured.Lock()
	defer measured.Unlock()
	if !measured.on {
		return ctx
	}
	pcs := make([]uintptr, 128)
	frames, q := runtime.CallersFrames(pcs[:runtime.Callers(2, pcs)]), MeasuredQuery{SQL: d.SQL, Frames: []MeasuredFrame{}}
	for {
		f, more := frames.Next()
		if rest, ok := strings.CutPrefix(f.Function, "${module}/"); ok && !strings.HasPrefix(rest, "tests") && !strings.Contains(rest, "measureTracer") {
			dir, _, _ := strings.Cut(rest, ".")
			q.Frames = append(q.Frames, MeasuredFrame{dir + f.File[strings.LastIndex(f.File, "/"):], f.Line, f.Function})
		}
		if !more {
			break
		}
	}
	measured.list = append(measured.list, q)
	return ctx
}
func (measureTracer) TraceQueryEnd(context.Context, *pgx.Conn, pgx.TraceQueryEndData) {}

func MeasureStart() {
	measured.Lock()
	defer measured.Unlock()
	measured.on, measured.list = os.Getenv("MEASURE_PLACES") != "", nil
}

func MeasureTake() []MeasuredQuery {
	measured.Lock()
	defer measured.Unlock()
	measured.on = false
	return measured.list
}

func measuredPool(ctx context.Context, cfg *pgxpool.Config) (*pgxpool.Pool, error) {
	if os.Getenv("MEASURE_PLACES") != "" {
		cfg.ConnConfig.Tracer = measureTracer{}
	}
	return pgxpool.NewWithConfig(ctx, cfg)
}

func measuredURL(ctx context.Context, url string) (*pgxpool.Pool, error) {
	cfg, err := pgxpool.ParseConfig(url)
	if err != nil {
		return nil, err
	}
	return measuredPool(ctx, cfg)
}
`;

/** Добавка к -overlay: пул тестов с трассировщиком. Включается переменной MEASURE_PLACES, иначе запросы идут как обычно. */
export function placesOverlay(go        , module        , work        )                         {
  const dir = join(go, 'pg'), OPEN = 'pgxpool.NewWithConfig(ctx, cfg)', NEW = 'pgxpool.New(ctx, url)';   // Open — у проекта со своей схемой
  const pools = readdirSync(dir).filter(f => /^zz_.*\.go$/.test(f) && !f.endsWith('_test.go')).map(f => join(dir, f))
    .map(path => ({ path, text: readFileSync(path, 'utf8') })).filter(f => f.text.includes(OPEN) || f.text.includes(NEW));
  if (pools.length !== 1) throw new Error(`${dir}: не найдено место, где тесты открывают базу`);
  const put = (name        , text        ) => { writeFileSync(join(work, name), text); return join(work, name); };
  return { [pools[0].path]: put('pool.go', pools[0].text.replace(OPEN, 'measuredPool(ctx, cfg)').replace(NEW, 'measuredURL(ctx, url)')), [join(dir, 'zz_measure.go')]: put('places.go', tracer(module)) };
}

const indent = (s        ) => /^\t*/.exec(s) [0].length;
/** Разбор стеков одного проекта. root — каталог Go в адресах кода; read — текст файла (контроль подставляет изменённый). */
export function placeReader(ir    , root        , read = (file        ) => readFileSync(join(root, file), 'utf8'))                       {
  const plan = domainPlan(ir), ops = new Map                (), types = new Map(Object.keys(ir.aggregates).map(t => [goPlural(t), t])), files = new Map                  ();
  for (const [type, a] of Object.entries(ir.aggregates)) {
    const { receiver } = plan.place(type);
    for (const name of Object.keys(a.commands)) for (const m of [name, plan.transaction(type, name).method]) ops.set(`${receiver}.${m}`, `${type}.${name}`);
    for (const name of Object.keys(a.views ?? {})) for (const m of [name, `${name}Count`]) ops.set(`${receiver}.${m}`, `${type}.${name}`);
  }
  const sites = new Map([...siteAddresses(ir)].map(([site, address]) => [address, site])), isView = (op        ) => { const [t, n] = op.split('.'); return !(n in ir.aggregates[t].commands); };
  const lines = (file        ) => files.get(file) ?? files.set(file, read(file).split('\n')).get(file) ;
  const opOf = (f       ) => { const m = [...f.func.matchAll(/\(\*?(\w+)\)\.(\w+)/g)].pop(); return m && ops.get(`${m[1]}.${m[2]}`); };
  // строка и те, внутри которых она стоит, — по отступам
  const around = (f       )           => {
    const all = lines(f.file), out = [all[f.line - 1] ?? ''];
    for (let i = f.line - 2, depth = indent(out[0]); i >= 0 && depth > 0; i--) if (all[i].trim() && indent(all[i]) < depth) { depth = indent(all[i]); out.push(all[i]); }
    return out;
  };
  const linkOf = (xs          ) => { for (const x of xs) { const m = /^\t*(\w+) := specrt\.(?:Lazy|Loader|ListLoader)\(/.exec(x); if (m) return /\/\/ @refs? (\S+)/.exec(x)?.[1] ?? m[1]; } };
  const useOf = (f       )                     => {
    const all = lines(f.file), own = all[f.line - 1] ?? '';
    for (let i = f.line - 1; i >= Math.max(0, f.line - 4); i--) { const m = /\/\/ (\w+\.(?:\w+\.)?@(?:guard|readGuard)[^\s:]*):/.exec(all[i]); if (m) return m[1]; if (i < f.line - 1 && !/^\s*\/\//.test(all[i])) break; }
    const set = /^\t*(\w+)\.(\w+) = /.exec(own);
    if (set?.[1] === 'n') for (let i = f.line - 2; i >= 0; i--) {
      const made = /^\t*n := &(\w+)\{/.exec(all[i])?.[1], field = made && Object.keys(ir.aggregates[made]?.fields ?? {}).find(k => pascal(k) === set[2]);
      if (made) return field && `${made}.${field}`;
    }
  };
  return q => {
    const at = q.frames[0], own = q.frames.filter(f => !f.file.startsWith('pg/') && !f.file.startsWith('api/')), through           = [];
    for (const f of [...own].reverse()) { const op = opOf(f); if (op && through.at(-1) !== op) through.push(op); }
    const go = at ? `${root}/${at.file}:${at.line}` : root, op = through.at(-1), source = op ? ir.commandSources?.[op] : undefined;
    const place = (kind               , name         , more                 = {})        => {
      const location = more.location ?? source?.declaration;
      return { kind, through, ...(name ? { name } : {}), ...more, ...(location ? { location } : {}), go };
    };
    if (!own.length) return place('code');
    if (own[0].file.startsWith('impl/')) return { ...place('code'), go: `${root}/${own[0].file}:${own[0].line}` };
    const xs = around(own[0]), call = /\bst\.(\w+)\(\)\.(\w+)\(/.exec(xs[0].replace(/specrt\.CreateAll\(ctx, (st\.\w+\(\)), /, '$1.Create(')), type = call && types.get(call[1]);
    if (call?.[1] === 'Journal') return place(call[2] === 'Done' ? 'repeat' : 'journal');
    if (call?.[1] === 'Outbox') return place('events');
    if (call?.[1] === 'Notifications' || own.some(f => /\(\*Base\)\.Notify\b/.test(f.func))) return place('notify');
    if (call?.[1] === 'Numbers') return place('number', /"([^"]+)"/.exec(xs[0])?.[1]);
    const made = /specrt\.NewID\(ctx, st, s\.IDs, "(\w+)"/.exec(xs[0])?.[1];
    if (made) return place('id', made);
    if (!op) return place('answer', type ?? undefined);
    if (type && call [2] === 'Create') return place('create', type, source?.creates?.length === 1 ? { location: source.creates[0] } : {});
    if (type && call [2] === 'Save') return place('save', type);
    const link = linkOf(xs);
    if (link) {
      let usedBy                    ;
      for (const f of own.slice(1)) { if (opOf(f) !== op || (usedBy = useOf(f))) break; }
      const check = usedBy && ir.checkSources?.[sites.get(usedBy) ?? usedBy];
      return place('link', link, { ...(usedBy ? { usedBy } : {}), ...(check ? { location: check } : {}) });
    }
    if (isView(op)) return place('view', type ?? undefined);
    if (/^\t*eachList, err := /.test(xs[0]) || xs.some(x => /^\t*for _, rid := range eachIDs /.test(x))) return place('each', type ?? undefined);
    if (type && /^\t*x, err := /.test(xs[0])) return place('own', type);
    return type ? place('read', type) : place('code');
  };
}

const TEXT                                = { own: 'запись команды', link: 'связь', each: 'вызов у каждой записи', read: 'чтение', view: 'отбор списка', create: 'создание', save: 'сохранение', id: 'id новой записи', number: 'номер',
  repeat: 'не повтор ли это запроса', journal: 'журнал действий', events: 'события', notify: 'уведомления', answer: 'ответ на запрос', code: 'код проекта' };
/** Место словами: «Visit.Complete: связь services — для Invoice.lines (tsp/visit.tsp:153)». within — о какой команде речь: её имя не повторяется. */
export const placeText = (p       , within         ) => `${p.through.length && !(p.through.length === 1 && p.through[0] === within) ? `${p.through.join(' → ')}: ` : ''}${TEXT[p.kind]}${p.name ? ` ${p.name}` : ''}${p.usedBy ? ` — для ${p.usedBy}` : ''}${p.location ? ` (${p.location.file}:${p.location.line})` : ''}`;
