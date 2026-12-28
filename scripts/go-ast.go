// Разбор заготовок одним запуском на генератор. Только стандартная библиотека:
// проект ещё не собран, пакетов, на которые он ссылается, может не быть на диске.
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

type dependency struct {
	Path, Alias string
	Single      bool
}

type declaration struct {
	Name, Receiver string
	Start          int // смещение в UTF-8, включая документацию
	Refs           []string
	Embed          bool
}

type file struct {
	PackageEnd, ImportsEnd int
	Imports                []dependency
	Decls                  []declaration
}

func nameOf(expr ast.Expr) string {
	switch x := expr.(type) {
	case *ast.Ident:
		return x.Name
	case *ast.StarExpr:
		return nameOf(x.X)
	case *ast.IndexExpr:
		return nameOf(x.X)
	case *ast.IndexListExpr:
		return nameOf(x.X)
	}
	return ""
}

func analyze(path, src string) (file, error) {
	fs := token.NewFileSet()
	f, err := parser.ParseFile(fs, path, src, parser.ParseComments)
	if err != nil {
		return file{}, err
	}
	offset := func(p token.Pos) int { return fs.PositionFor(p, false).Offset }
	out := file{PackageEnd: offset(f.Name.End()), ImportsEnd: offset(f.Name.End())}
	for _, decl := range f.Decls {
		var doc *ast.CommentGroup
		d := declaration{Start: offset(decl.Pos())}
		switch x := decl.(type) {
		case *ast.FuncDecl:
			doc, d.Name = x.Doc, x.Name.Name
			if x.Recv != nil && len(x.Recv.List) > 0 {
				d.Receiver = nameOf(x.Recv.List[0].Type)
			}
		case *ast.GenDecl:
			if x.Tok == token.IMPORT {
				out.ImportsEnd = offset(x.End())
				for _, spec := range x.Specs {
					i := spec.(*ast.ImportSpec)
					path, err := strconv.Unquote(i.Path.Value)
					if err != nil {
						return file{}, err
					}
					dep := dependency{Path: path, Single: !x.Lparen.IsValid()}
					if i.Name != nil {
						dep.Alias = i.Name.Name
					}
					out.Imports = append(out.Imports, dep)
				}
				continue
			}
			doc = x.Doc
			if len(x.Specs) == 1 && !x.Lparen.IsValid() {
				switch spec := x.Specs[0].(type) {
				case *ast.TypeSpec:
					d.Name = spec.Name.Name
				case *ast.ValueSpec:
					d.Name = spec.Names[0].Name
				}
			}
		}
		if doc != nil {
			d.Start = offset(doc.Pos())
		}
		// Разрешение имён в go/parser оставляем включённым: у параметра,
		// получателя и локальной переменной есть Obj, у ссылки на пакет — нет.
		seen := map[string]bool{}
		ast.Inspect(decl, func(n ast.Node) bool {
			switch e := n.(type) {
			case *ast.SelectorExpr:
				if id, ok := e.X.(*ast.Ident); ok && id.Obj == nil && !seen[id.Name] {
					d.Refs = append(d.Refs, id.Name)
					seen[id.Name] = true
				}
			case *ast.Comment:
				if strings.HasPrefix(e.Text, "//go:embed ") || strings.HasPrefix(e.Text, "//go:embed\t") {
					d.Embed = true
				}
			}
			return true
		})
		out.Decls = append(out.Decls, d)
	}
	return out, nil
}

func run() error {
	var sources map[string]string
	if err := json.NewDecoder(os.Stdin).Decode(&sources); err != nil {
		return err
	}
	files := map[string]file{}
	paths := make([]string, 0, len(sources))
	for path := range sources {
		paths = append(paths, path)
	}
	sort.Strings(paths)
	for _, path := range paths {
		f, err := analyze(path, sources[path])
		if err != nil {
			return err
		}
		files[path] = f
	}
	return json.NewEncoder(os.Stdout).Encode(files)
}

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
