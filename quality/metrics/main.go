// Из tools/specscript запустить npm run quality:metrics.
// Замеры генератора. С --max-complexity и --max-nesting — проверка: функция генератора сложнее — код 1.
package main

import (
	"bytes"
	"encoding/json"
	"flag"
	"fmt"
	"go/ast"
	"go/format"
	"go/parser"
	"go/token"
	"io/fs"
	"log"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

type function struct {
	where      string
	complexity int
	nesting    int
}

type metrics struct {
	files, lines, bytes int
	functions           []function
	bodies              map[string][]string
}

// Решения в замыканиях относятся к содержащей функции.
func measure(body *ast.BlockStmt) (complexity, statements int) {
	complexity = 1
	ast.Inspect(body, func(n ast.Node) bool {
		switch x := n.(type) {
		case *ast.IfStmt, *ast.ForStmt, *ast.RangeStmt:
			complexity++
		case *ast.CaseClause:
			if x.List != nil {
				complexity++
			}
		case *ast.CommClause:
			if x.Comm != nil {
				complexity++
			}
		case *ast.BinaryExpr:
			if x.Op == token.LAND || x.Op == token.LOR {
				complexity++
			}
		}
		switch n.(type) {
		case *ast.BlockStmt, *ast.EmptyStmt, *ast.CaseClause, *ast.CommClause:
		case ast.Stmt:
			statements++
		}
		return true
	})
	return
}

// Наибольшая вложенность: условия, циклы, выборы и функции друг в друге; else if — тот же уровень.
func nesting(body *ast.BlockStmt) int {
	deepest := 0
	var walk func(n ast.Node, depth int)
	walk = func(n ast.Node, depth int) {
		deepest = max(deepest, depth)
		ast.Inspect(n, func(x ast.Node) bool {
			if x == n {
				return true
			}
			switch x := x.(type) {
			case *ast.IfStmt:
				for _, part := range []ast.Node{x.Init, x.Cond} {
					if part != nil {
						walk(part, depth)
					}
				}
				walk(x.Body, depth+1)
				if next, ok := x.Else.(*ast.IfStmt); ok {
					walk(&ast.BlockStmt{List: []ast.Stmt{next}}, depth)
				} else if x.Else != nil {
					walk(x.Else, depth+1)
				}
				return false
			case *ast.ForStmt, *ast.RangeStmt, *ast.SwitchStmt, *ast.TypeSwitchStmt, *ast.SelectStmt, *ast.FuncLit:
				walk(x, depth+1)
				return false
			}
			return true
		})
	}
	walk(body, 0)
	return deepest
}

// К какой части проекта относится файл: код генератора, его тесты из сценариев, ручной код, общий runtime
// инструментов. Пусто — файл не считаем (тесты, написанные руками, и чужие модули).
func part(path string) string {
	name := path[strings.LastIndex(path, "/")+1:]
	switch {
	case !strings.HasSuffix(name, ".go") || strings.HasSuffix(name, "_test.go") && !strings.HasPrefix(name, "zz_"):
		return ""
	case strings.HasPrefix(path, "third_party/specscript/"):
		return "runtime"
	case strings.HasPrefix(path, "third_party/"):
		return ""
	case strings.HasPrefix(name, "zz_") && (strings.HasPrefix(path, "tests/") || strings.HasSuffix(name, "_test.go")):
		return "generatedTests"
	case strings.HasPrefix(name, "zz_"):
		return "generated"
	}
	return "handwritten"
}

// Тип получателя с точкой: у разных типов методы называются одинаково.
func receiver(fn *ast.FuncDecl) string {
	if fn.Recv == nil || len(fn.Recv.List) == 0 {
		return ""
	}
	t := fn.Recv.List[0].Type
	for {
		switch x := t.(type) {
		case *ast.StarExpr:
			t = x.X
		case *ast.IndexExpr:
			t = x.X
		case *ast.IndexListExpr:
			t = x.X
		case *ast.Ident:
			return x.Name + "."
		default:
			return ""
		}
	}
}

func scan(dir string) (metrics, error) {
	return scanPart(dir, func(path string) bool {
		name := path[strings.LastIndex(path, "/")+1:]
		return !strings.HasPrefix(path, "third_party/") && strings.HasPrefix(name, "zz_") && strings.HasSuffix(name, ".go") && !strings.HasSuffix(name, "_test.go")
	})
}

func scanPart(dir string, want func(path string) bool) (metrics, error) {
	m := metrics{bodies: make(map[string][]string)}
	err := fs.WalkDir(os.DirFS(dir), ".", func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() {
			if d.Name() == "vendor" || d.Name() == "node_modules" {
				return fs.SkipDir
			}
			return nil
		}
		if !want(path) {
			return nil
		}
		text, err := os.ReadFile(filepath.Join(dir, path))
		if err != nil {
			return err
		}
		m.files++
		m.bytes += len(text)
		m.lines += bytes.Count(text, []byte("\n"))
		set := token.NewFileSet()
		file, err := parser.ParseFile(set, filepath.Join(dir, path), text, parser.SkipObjectResolution)
		if err != nil {
			return err
		}
		for _, decl := range file.Decls {
			fn, ok := decl.(*ast.FuncDecl)
			if !ok || fn.Body == nil {
				continue
			}
			where := fmt.Sprintf("%s:%d %s", path, set.Position(fn.Pos()).Line, receiver(fn)+fn.Name.Name)
			cc, statements := measure(fn.Body)
			m.functions = append(m.functions, function{where, cc, nesting(fn.Body)})
			if statements < 10 {
				continue
			}
			var buf bytes.Buffer
			if err := format.Node(&buf, token.NewFileSet(), fn.Body); err != nil {
				return err
			}
			key := buf.String()
			m.bodies[key] = append(m.bodies[key], where)
		}
		return nil
	})
	sort.SliceStable(m.functions, func(i, j int) bool { return m.functions[i].complexity > m.functions[j].complexity })
	return m, err
}

// Сводка части для quality --metrics
type summary struct {
	Files         int `json:"files"`
	Lines         int `json:"lines"`
	Bytes         int `json:"bytes"`
	Functions     int `json:"functions"`
	ComplexityP95 int `json:"complexityP95"`
	ComplexityMax int `json:"complexityMax"`
	NestingMax    int `json:"nestingMax"`
	Copies        int `json:"copies"` // повторы одинаковых тел от десяти операторов
}

func printJSON(dir string) error {
	out := make(map[string]summary)
	for _, name := range []string{"generated", "generatedTests", "handwritten", "runtime"} {
		m, err := scanPart(dir, func(path string) bool { return part(path) == name })
		if err != nil {
			return err
		}
		s := summary{Files: m.files, Lines: m.lines, Bytes: m.bytes, Functions: len(m.functions)}
		if n := len(m.functions); n > 0 {
			s.ComplexityP95, s.ComplexityMax = m.functions[n/20].complexity, m.functions[0].complexity
		}
		for _, f := range m.functions {
			s.NestingMax = max(s.NestingMax, f.nesting)
		}
		for _, g := range m.bodies {
			s.Copies += len(g) - 1
		}
		if m.files > 0 {
			out[name] = s
		}
	}
	return json.NewEncoder(os.Stdout).Encode(out)
}

// Функции генератора поимённо, без номеров строк: так их сравнивают между выпусками.
func printFunctions(dir string) error {
	m, err := scan(dir)
	if err != nil {
		return err
	}
	type item struct {
		Name       string `json:"name"`
		Complexity int    `json:"complexity"`
		Nesting    int    `json:"nesting"`
	}
	out := []item{}
	for _, f := range m.functions {
		place, name, _ := strings.Cut(f.where, " ")
		file, _, _ := strings.Cut(place, ":")
		out = append(out, item{file + " " + name, f.complexity, f.nesting})
	}
	return json.NewEncoder(os.Stdout).Encode(out)
}

// Функции генератора за порогом (0 — порога нет).
func exceeding(dir string, complexity, nesting int) ([]string, error) {
	m, err := scan(dir)
	if err != nil {
		return nil, err
	}
	if len(m.functions) == 0 {
		return nil, fmt.Errorf("%s — нет функций в zz_*.go", dir)
	}
	var out []string
	for _, f := range m.functions {
		if complexity > 0 && f.complexity > complexity {
			out = append(out, fmt.Sprintf("%s — сложность %d, порог %d", f.where, f.complexity, complexity))
		}
		if nesting > 0 && f.nesting > nesting {
			out = append(out, fmt.Sprintf("%s — вложенность %d, порог %d", f.where, f.nesting, nesting))
		}
	}
	return out, nil
}

func main() {
	if len(os.Args) == 3 && os.Args[1] == "--json" {
		if err := printJSON(os.Args[2]); err != nil {
			log.Fatal(err)
		}
		return
	}
	if len(os.Args) == 3 && os.Args[1] == "--functions" {
		if err := printFunctions(os.Args[2]); err != nil {
			log.Fatal(err)
		}
		return
	}
	maxComplexity := flag.Int("max-complexity", 0, "наибольшая сложность функции; 0 — без проверки")
	maxNesting := flag.Int("max-nesting", 0, "наибольшая вложенность функции; 0 — без проверки")
	flag.Parse()
	if flag.NArg() == 0 {
		log.Fatal("укажите каталог сгенерированного Go")
	}
	if *maxComplexity > 0 || *maxNesting > 0 {
		failed := false
		for _, dir := range flag.Args() {
			over, err := exceeding(dir, *maxComplexity, *maxNesting)
			if err != nil {
				log.Fatal(err)
			}
			for _, line := range over {
				fmt.Printf("✖ %s: %s\n", dir, line)
				failed = true
			}
		}
		if failed {
			os.Exit(1)
		}
		fmt.Printf("✔ функции генератора: сложность не больше %d, вложенность не больше %d\n", *maxComplexity, *maxNesting)
		return
	}
	for _, dir := range flag.Args() {
		m, err := scan(dir)
		if err != nil {
			log.Fatal(err)
		}
		n := len(m.functions)
		if n == 0 {
			log.Fatalf("%s — нет функций в zz_*.go", dir)
		}
		fmt.Printf("%s — функций %d, 95-й процентиль сложности %d\n", dir, n, m.functions[n/20].complexity)
		for _, f := range m.functions[:min(n, 5)] {
			fmt.Printf("  %4d  %s\n", f.complexity, f.where)
		}
		var groups []string
		copies := 0
		for _, g := range m.bodies {
			if len(g) < 2 {
				continue
			}
			copies += len(g) - 1
			groups = append(groups, strings.Join(g, " · "))
		}
		sort.Strings(groups)
		fmt.Printf("  Групп одинаковых тел %d, повторов %d\n", len(groups), copies)
		for _, group := range groups {
			fmt.Printf("  %s\n", group)
		}
	}
}
