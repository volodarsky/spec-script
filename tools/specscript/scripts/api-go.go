// Экспортируемый API пакетов Go — по строке на объявление, без комментариев и тел функций.
// compat.sh сравнивает вывод до и после обновления: прежние строки должны сохраниться.
//
//	go run api-go.go <каталог пакета>...
//
// Только стандартная библиотека; пакет не компилируется — читается исходный текст (*_test.go пропускаются).
package main

import (
	"bytes"
	"fmt"
	"go/ast"
	"go/parser"
	"go/printer"
	"go/token"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

func main() {
	var lines []string
	for _, dir := range os.Args[1:] {
		fset := token.NewFileSet()
		files, err := filepath.Glob(filepath.Join(dir, "*.go"))
		if err != nil {
			fail(err)
		}
		for _, path := range files {
			if strings.HasSuffix(path, "_test.go") {
				continue
			}
			f, err := parser.ParseFile(fset, path, nil, parser.SkipObjectResolution)
			if err != nil {
				fail(err)
			}
			pkg := filepath.ToSlash(dir) + ": "
			for _, d := range f.Decls {
				for _, l := range decl(fset, d) {
					lines = append(lines, pkg+l)
				}
			}
		}
	}
	sort.Strings(lines)
	for i, l := range lines {
		if i == 0 || l != lines[i-1] {
			fmt.Println(l)
		}
	}
}

func fail(err error) {
	fmt.Fprintln(os.Stderr, err)
	os.Exit(1)
}

func text(fset *token.FileSet, n any) string {
	var b bytes.Buffer
	if err := (&printer.Config{Mode: printer.RawFormat}).Fprint(&b, fset, n); err != nil {
		fail(err)
	}
	return strings.Join(strings.Fields(b.String()), " ")
}

func exported(name string) bool { return ast.IsExported(name) }

// Получатель метода — экспортируемый тип (указатель или нет).
func receiver(fd *ast.FuncDecl) (string, bool) {
	if fd.Recv == nil {
		return "", true
	}
	t := fd.Recv.List[0].Type
	if s, ok := t.(*ast.StarExpr); ok {
		t = s.X
	}
	if ix, ok := t.(*ast.IndexExpr); ok {
		t = ix.X
	}
	if ix, ok := t.(*ast.IndexListExpr); ok {
		t = ix.X
	}
	id, ok := t.(*ast.Ident)
	return id.Name, ok && exported(id.Name)
}

func decl(fset *token.FileSet, d ast.Decl) []string {
	switch d := d.(type) {
	case *ast.FuncDecl:
		recv, ok := receiver(d)
		if !ok || !exported(d.Name.Name) {
			return nil
		}
		sig := text(fset, d.Type)
		if recv != "" {
			return []string{fmt.Sprintf("method %s.%s %s", recv, d.Name.Name, strings.TrimPrefix(sig, "func"))}
		}
		return []string{fmt.Sprintf("func %s%s", d.Name.Name, strings.TrimPrefix(sig, "func"))}
	case *ast.GenDecl:
		var out []string
		for _, s := range d.Specs {
			switch s := s.(type) {
			case *ast.TypeSpec:
				if !exported(s.Name.Name) {
					continue
				}
				out = append(out, typeLines(fset, s)...)
			case *ast.ValueSpec:
				for i, n := range s.Names {
					if !exported(n.Name) {
						continue
					}
					l := fmt.Sprintf("%s %s", d.Tok, n.Name)
					if s.Type != nil {
						l += " " + text(fset, s.Type)
					} else if d.Tok == token.CONST && i < len(s.Values) {
						l += " = " + text(fset, s.Values[i])
					}
					out = append(out, l)
				}
			}
		}
		return out
	}
	return nil
}

// Структура и интерфейс — строка на экспортируемое поле или метод: новое поле не меняет прежних строк.
func typeLines(fset *token.FileSet, s *ast.TypeSpec) []string {
	name := s.Name.Name
	if s.TypeParams != nil {
		var params []string
		for _, f := range s.TypeParams.List {
			var names []string
			for _, n := range f.Names {
				names = append(names, n.Name)
			}
			params = append(params, strings.Join(names, ", ")+" "+text(fset, f.Type))
		}
		name += "[" + strings.Join(params, ", ") + "]"
	}
	alias := ""
	if s.Assign.IsValid() {
		alias = "= "
	}
	switch t := s.Type.(type) {
	case *ast.StructType:
		out := []string{"type " + name + " struct"}
		for _, f := range t.Fields.List {
			ft := text(fset, f.Type)
			if len(f.Names) == 0 {
				out = append(out, fmt.Sprintf("field %s embeds %s", name, ft))
			}
			for _, n := range f.Names {
				if exported(n.Name) {
					tag := ""
					if f.Tag != nil {
						tag = " " + f.Tag.Value
					}
					out = append(out, fmt.Sprintf("field %s.%s %s%s", name, n.Name, ft, tag))
				}
			}
		}
		return out
	case *ast.InterfaceType:
		// Метод интерфейса, который реализует проект, — тоже контракт: новый обязательный метод несовместим.
		out := []string{"type " + name + " interface"}
		for _, m := range t.Methods.List {
			if len(m.Names) == 0 {
				out = append(out, fmt.Sprintf("interface %s embeds %s", name, text(fset, m.Type)))
			}
			for _, n := range m.Names {
				out = append(out, fmt.Sprintf("interface %s.%s %s", name, n.Name, strings.TrimPrefix(text(fset, m.Type), "func")))
			}
		}
		return out
	default:
		return []string{fmt.Sprintf("type %s %s%s", name, alias, text(fset, s.Type))}
	}
}
