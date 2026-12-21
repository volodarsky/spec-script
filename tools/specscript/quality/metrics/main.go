// Из tools/specscript запустить npm run quality:metrics.
// Только замеры генератора, без порога на сложность и число копий.
package main

import (
	"bytes"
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
}

type metrics struct {
	functions []function
	bodies    map[string][]string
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

func scan(dir string) (metrics, error) {
	m := metrics{bodies: make(map[string][]string)}
	err := fs.WalkDir(os.DirFS(dir), ".", func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() {
			if d.Name() == "vendor" || d.Name() == "third_party" || d.Name() == "node_modules" {
				return fs.SkipDir
			}
			return nil
		}
		name := d.Name()
		if !strings.HasPrefix(name, "zz_") || !strings.HasSuffix(name, ".go") || strings.HasSuffix(name, "_test.go") {
			return nil
		}
		set := token.NewFileSet()
		file, err := parser.ParseFile(set, filepath.Join(dir, path), nil, parser.SkipObjectResolution)
		if err != nil {
			return err
		}
		for _, decl := range file.Decls {
			fn, ok := decl.(*ast.FuncDecl)
			if !ok || fn.Body == nil {
				continue
			}
			where := fmt.Sprintf("%s:%d %s", path, set.Position(fn.Pos()).Line, fn.Name)
			cc, statements := measure(fn.Body)
			m.functions = append(m.functions, function{where, cc})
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

func main() {
	if len(os.Args) < 2 {
		log.Fatal("укажите каталог сгенерированного Go")
	}
	for _, dir := range os.Args[1:] {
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
