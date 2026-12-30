// Наблюдение в готовом Go: копия файлов команд с отметками решений — для сборки go build -overlay. Файлы проекта не
// меняются и не генерируются заново: проверяется тот код, который лежит на диске. Правка — вставкой текста по местам
// синтаксического дерева, поэтому выражения модели исполняются как были и ровно один раз.
package main

import (
	"encoding/json"
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
	"os"
	"sort"
	"strconv"
	"strings"
)

// команда модели: где она в Go и какие места в ней ждать
type command struct {
	Receiver, Public, Method string
	Op, Type, State          string   // Invoice.Pay, Invoice, Status
	Branches                 []string // адреса веток по порядку
}

type request struct {
	Files    []string
	Package  string // путь пакета наблюдения
	Repos    map[string]string
	Commands []command
}

type response struct {
	Files map[string]string
	Sites map[string][]string // Invoice.Pay → размеченные адреса; команды нет — не найдена
}

type edit struct {
	at   int
	text string
}

type observer struct {
	req   request
	fset  *token.FileSet
	src   string
	file  *ast.File
	edits []edit
	sites map[string][]string
}

func (o *observer) pos(p token.Pos) int { return o.fset.PositionFor(p, false).Offset }
func (o *observer) insert(p token.Pos, text string) {
	o.edits = append(o.edits, edit{at: o.pos(p), text: text})
}
func (o *observer) wrap(n ast.Node, before, after string) {
	o.insert(n.Pos(), before)
	o.insert(n.End(), after)
}

// selector: a.b → «a», «b»
func selector(e ast.Expr) (string, string) {
	if s, ok := e.(*ast.SelectorExpr); ok {
		if x, ok := s.X.(*ast.Ident); ok {
			return x.Name, s.Sel.Name
		}
	}
	return "", ""
}

// refusal — отказ модели, который возвращает тело: ErrX или ErrX.With(…)
func refusal(body []ast.Stmt) string {
	if len(body) == 0 {
		return ""
	}
	ret, ok := body[len(body)-1].(*ast.ReturnStmt)
	if !ok || len(ret.Results) == 0 {
		return ""
	}
	e := ret.Results[len(ret.Results)-1]
	if call, ok := e.(*ast.CallExpr); ok {
		if with, ok := call.Fun.(*ast.SelectorExpr); ok && with.Sel.Name == "With" {
			e = with.X
		}
	}
	if id, ok := e.(*ast.Ident); ok && strings.HasPrefix(id.Name, "Err") {
		return strings.TrimPrefix(id.Name, "Err")
	}
	return ""
}

// address — адрес проверки из строки перед оператором: «// Invoice.Pay.@guard.Overpayment: …»
func (o *observer) address(s ast.Stmt, op string) string {
	line := o.fset.PositionFor(s.Pos(), false).Line
	for _, g := range o.file.Comments {
		for _, c := range g.List {
			if o.fset.PositionFor(c.Pos(), false).Line != line-1 {
				continue
			}
			text, found := strings.CutPrefix(c.Text, "// ")
			if at, _, ok := strings.Cut(text, ": "); found && ok && strings.HasPrefix(at, op+".@guard.") {
				return at
			}
		}
	}
	return ""
}

func (o *observer) status(sw *ast.SwitchStmt, c command) {
	for _, s := range sw.Body.List {
		cc := s.(*ast.CaseClause)
		if cc.List == nil {
			continue // не решено: сюда попадает только мусор в данных
		}
		o.insert(cc.Colon+1, fmt.Sprintf(" zzspectrace.Status(ctx, %q, string(x.%s), %q);", c.Type, c.State, refusal(cc.Body)))
	}
	o.sites[c.Op] = append(o.sites[c.Op], c.Op+".@status")
}

// isStatus — switch x.<поле состояния>
func isStatus(s ast.Stmt, c command) (*ast.SwitchStmt, bool) {
	sw, ok := s.(*ast.SwitchStmt)
	if !ok || sw.Tag == nil {
		return nil, false
	}
	x, f := selector(sw.Tag)
	return sw, x == "x" && f == c.State
}

// guard — отказ проверки: условие отказа исполняется один раз, исход отмечается после него
func (o *observer) guard(at string, cond ast.Expr, body *ast.BlockStmt, op string) {
	o.wrap(cond, fmt.Sprintf("zzspectrace.Refused(ctx, %q, %q, ", at, refusal(body.List)), ")")
	o.sites[op] = append(o.sites[op], at)
}

func (o *observer) command(fn *ast.FuncDecl, c command) error {
	// исход команды — после всех прежних defer (Recover превращает панику чтения связи в отказ)
	res := fn.Type.Results
	if len(res.List[0].Names) == 0 {
		o.insert(res.List[0].Pos(), "res_ ")
		o.insert(res.List[1].Pos(), "err_ ")
	}
	name := fn.Type.Results.List[1].Names
	if len(name) > 0 && name[0].Name != "err_" {
		return fmt.Errorf("%s: результат %s", c.Op, name[0].Name)
	}
	o.insert(fn.Body.Lbrace+1, fmt.Sprintf(" defer zzspectrace.Command(ctx, %q)(&err_);", c.Op))

	branched, last := false, token.NoPos
	for i, s := range fn.Body.List {
		if sw, ok := isStatus(s, c); ok {
			o.status(sw, c)
			continue
		}
		switch x := s.(type) {
		case *ast.IfStmt:
			// все статусы запрещены: проверка — внутри функции
			if as, ok := x.Init.(*ast.AssignStmt); ok && len(as.Rhs) == 1 {
				if call, ok := as.Rhs[0].(*ast.CallExpr); ok {
					if lit, ok := call.Fun.(*ast.FuncLit); ok && len(lit.Body.List) > 0 {
						if sw, ok := isStatus(lit.Body.List[0], c); ok {
							o.status(sw, c)
							continue
						}
					}
				}
			}
			at := o.address(s, c.Op)
			if at == "" {
				continue
			}
			if x.Else == nil && refusal(x.Body.List) != "" && refusal(x.Body.List) != "RulesMissing" && x.Init == nil {
				o.guard(at, x.Cond, x.Body, c.Op)
				continue
			}
			// внешнее правило: за проверкой порта — вызов с пояснением отказа
			if i+1 < len(fn.Body.List) {
				if rule, ok := fn.Body.List[i+1].(*ast.IfStmt); ok {
					if no, ok := rule.Else.(*ast.IfStmt); ok {
						o.guard(at, no.Cond, no.Body, c.Op)
					}
				}
			}
		case *ast.SwitchStmt:
			if x.Tag != nil || x.Init != nil {
				continue
			}
			if branched {
				return fmt.Errorf("%s: второй switch веток", c.Op)
			}
			branched = true
			for k, s := range x.Body.List {
				cc := s.(*ast.CaseClause)
				if k >= len(c.Branches) {
					break // ни одна ветка не подошла
				}
				if len(cc.List) == 1 {
					o.wrap(cc.List[0], fmt.Sprintf("zzspectrace.Branch(ctx, %q, ", c.Branches[k]), ")")
				} else {
					o.insert(cc.Colon+1, fmt.Sprintf(" zzspectrace.Branch(ctx, %q, true);", c.Branches[k]))
				}
				o.sites[c.Op] = append(o.sites[c.Op], c.Branches[k])
			}
		case *ast.DeclStmt:
			// var created, invoked — конец подготовки: дальше единственная ветка
			if d, ok := x.Decl.(*ast.GenDecl); ok && d.Tok == token.VAR {
				if v := d.Specs[0].(*ast.ValueSpec); v.Names[0].Name == "created" || v.Names[0].Name == "invoked" {
					last = x.End()
				}
			}
		case *ast.AssignStmt:
			// новый агрегат фабрики — первым в out.Created; созданные веткой (n, n2…) — уже после её выбора
			if a, b := selector(x.Lhs[0]); a == "out" && b == "Created" && strings.HasSuffix(o.src[:o.pos(x.End())], "ID: x.ID})") {
				last = x.End()
			}
		}
	}
	if !branched {
		if len(c.Branches) != 1 || !last.IsValid() {
			return fmt.Errorf("%s: ветки не найдены", c.Op)
		}
		o.insert(last, fmt.Sprintf("; zzspectrace.Branch(ctx, %q, true)", c.Branches[0]))
		o.sites[c.Op] = append(o.sites[c.Op], c.Branches[0])
	}

	var failed error
	ast.Inspect(fn.Body, func(n ast.Node) bool {
		switch x := n.(type) {
		case *ast.AssignStmt:
			if a, b := selector(x.Lhs[0]); a != "out" || b != "Events" {
				return true
			}
			call, ok := x.Rhs[0].(*ast.CallExpr)
			if !ok || len(call.Args) != 2 {
				return true
			}
			if a, b := selector(call.Args[0]); a != "out" || b != "Events" {
				return true // события вызванных уже отмечены там
			}
			if lit, ok := call.Args[1].(*ast.CompositeLit); ok {
				name := lit.Elts[0].(*ast.KeyValueExpr).Value.(*ast.BasicLit).Value
				o.insert(x.End(), fmt.Sprintf("; zzspectrace.Event(ctx, %s)", name))
			} else if id, ok := call.Args[1].(*ast.Ident); ok {
				o.insert(x.End(), fmt.Sprintf("; for _, e := range %s { zzspectrace.Event(ctx, e.Name) }", id.Name))
			}
		case *ast.CallExpr:
			// st.Invoices().Save(ctx, x)
			sel, ok := x.Fun.(*ast.SelectorExpr)
			// specrt.CreateAll(ctx, st.Tasks(), nList) — запись пачкой: в трассе каждая своя
			if ok && sel.Sel.Name == "CreateAll" && len(x.Args) == 3 {
				repo, is := x.Args[1].(*ast.CallExpr)
				if !is {
					return true
				}
				_, name := selector(repo.Fun)
				agg, known := o.req.Repos[name]
				if !known {
					failed = fmt.Errorf("%s: хранилище %s", c.Op, name)
					return false
				}
				o.wrap(x, fmt.Sprintf("zzspectrace.Creates(ctx, %q, len(%s), ", agg, o.src[o.pos(x.Args[2].Pos()):o.pos(x.Args[2].End())]), ")")
				return true
			}
			if !ok || sel.Sel.Name != "Save" && sel.Sel.Name != "Create" && sel.Sel.Name != "Delete" {
				return true
			}
			repo, ok := sel.X.(*ast.CallExpr)
			if !ok {
				return true
			}
			st, name := selector(repo.Fun)
			if st != "st" {
				return true
			}
			agg, ok := o.req.Repos[name]
			if !ok {
				failed = fmt.Errorf("%s: хранилище %s", c.Op, name)
				return false
			}
			kind := map[string]string{"Save": "write", "Create": "create", "Delete": "write"}[sel.Sel.Name]
			o.wrap(x, fmt.Sprintf("zzspectrace.Write(ctx, %q, %q, ", kind, agg), ")")
		}
		return true
	})
	return failed
}

// public — граница транзакции: каждая попытка с начала, исход — после UOW.Do; события — когда попали в outbox
func (o *observer) public(fn *ast.FuncDecl, c command) error {
	for _, s := range fn.Body.List {
		as, ok := s.(*ast.AssignStmt)
		if !ok || len(as.Rhs) != 1 {
			continue
		}
		call, ok := as.Rhs[0].(*ast.CallExpr)
		if !ok || len(call.Args) != 2 {
			continue
		}
		lit, ok := call.Args[1].(*ast.FuncLit)
		if sel, is := call.Fun.(*ast.SelectorExpr); !ok || !is || sel.Sel.Name != "Do" {
			continue
		}
		o.insert(lit.Body.Lbrace+1, " zzspectrace.Attempt(ctx);")
		o.insert(as.End(), fmt.Sprintf("; zzspectrace.Finish(ctx, %q, err)", c.Op))
		ast.Inspect(lit.Body, func(n ast.Node) bool {
			if add, ok := n.(*ast.CallExpr); ok && len(add.Args) == 2 {
				if sel, ok := add.Fun.(*ast.SelectorExpr); ok && sel.Sel.Name == "Add" {
					if box, ok := sel.X.(*ast.CallExpr); ok {
						if _, name := selector(box.Fun); name == "Outbox" {
							o.wrap(add, "zzspectrace.Outbox(ctx, out.Events, ", ")")
						}
					}
				}
			}
			return true
		})
		return nil
	}
	return fmt.Errorf("%s: нет границы транзакции", c.Op)
}

func (o *observer) apply() string {
	sort.SliceStable(o.edits, func(i, j int) bool { return o.edits[i].at < o.edits[j].at })
	var b strings.Builder
	from := 0
	for _, e := range o.edits {
		b.WriteString(o.src[from:e.at])
		b.WriteString(e.text)
		from = e.at
	}
	b.WriteString(o.src[from:])
	return b.String()
}

func run() error {
	var req request
	if err := json.NewDecoder(os.Stdin).Decode(&req); err != nil {
		return err
	}
	out := response{Files: map[string]string{}, Sites: map[string][]string{}}
	for _, path := range req.Files {
		src, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		o := &observer{req: req, fset: token.NewFileSet(), src: string(src), sites: out.Sites}
		if o.file, err = parser.ParseFile(o.fset, path, src, parser.ParseComments); err != nil {
			return err
		}
		for _, d := range o.file.Decls {
			fn, ok := d.(*ast.FuncDecl)
			if !ok || fn.Recv == nil {
				continue
			}
			star, ok := fn.Recv.List[0].Type.(*ast.StarExpr)
			if !ok {
				continue
			}
			receiver, ok := star.X.(*ast.Ident)
			if !ok {
				continue
			}
			for _, c := range req.Commands {
				if c.Receiver != receiver.Name {
					continue
				}
				switch fn.Name.Name {
				case c.Method:
					err = o.command(fn, c)
				case c.Public:
					err = o.public(fn, c)
				}
				if err != nil {
					return err
				}
			}
		}
		if len(o.edits) > 0 {
			o.insert(o.file.Name.End(), "; import zzspectrace "+strconv.Quote(req.Package))
			out.Files[path] = o.apply()
		}
	}
	return json.NewEncoder(os.Stdout).Encode(out)
}

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
