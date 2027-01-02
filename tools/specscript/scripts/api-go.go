// Доступный клиенту API пакетов Go — по строке на объявление, поле и метод.
// compat.sh сравнивает вывод до и после обновления: прежние строки должны сохраниться.
//
//	go run api-go.go [-impl <пакеты проекта>] <каталог пакета>...
//
// Типы — из данных экспорта (go list -export), с учётом встраивания: поле или метод, доступные
// через встроенную структуру, — строка самого типа; имя встроенной приватной структуры не важно.
// Интерфейс, который реализует тип из -impl (код проекта, например ./impl/...), — ещё одна строка
// с полным набором методов: новый обязательный метод ломает реализацию и меняет эту строку.
// Только стандартная библиотека.
package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"go/ast"
	"go/importer"
	"go/parser"
	"go/token"
	"go/types"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
)

// ownTag — метка для самого specrt (служебное поле записи): договор с клиентом — имя, тип и ключ JSON — от неё не зависит.
var ownTag = regexp.MustCompile(`\bspecrt:"[^"]*"`)

type listed struct {
	ImportPath string
	Dir        string
	Export     string
	GoFiles    []string
	DepOnly    bool
	Error      *struct{ Err string }
}

func main() {
	implFlag := flag.String("impl", "", "пакеты кода проекта через запятую (шаблоны go list)")
	flag.Parse()
	dirs := flag.Args()
	var impl []string
	if *implFlag != "" {
		impl = strings.Split(*implFlag, ",")
	}

	pkgs, err := list(append(append([]string{}, patterns(dirs)...), impl...))
	if err != nil {
		fail(err)
	}
	exports := map[string]string{}
	for _, p := range pkgs {
		exports[p.ImportPath] = p.Export
	}
	fset := token.NewFileSet()
	imp := importer.ForCompiler(fset, "gc", func(path string) (io.ReadCloser, error) {
		f, ok := exports[path]
		if !ok || f == "" {
			return nil, fmt.Errorf("нет данных экспорта пакета %s", path)
		}
		return os.Open(f)
	})
	load := func(p listed) *types.Package {
		tp, err := imp.Import(p.ImportPath)
		if err != nil {
			fail(err)
		}
		return tp
	}

	// Пакеты по каталогам из аргументов (в их порядке) и пакеты проекта.
	byDir := map[string]listed{}
	var implPkgs []*types.Package
	for _, p := range pkgs {
		if p.DepOnly {
			continue
		}
		byDir[realpath(p.Dir)] = p
	}
	if len(impl) > 0 {
		implList, err := list(impl)
		if err != nil {
			fail(err)
		}
		// Код проекта — из исходников: в данных экспорта нет приватных типов, недоступных снаружи.
		for _, p := range implList {
			if p.DepOnly {
				continue
			}
			var files []*ast.File
			for _, name := range p.GoFiles {
				f, err := parser.ParseFile(fset, filepath.Join(p.Dir, name), nil, parser.SkipObjectResolution)
				if err != nil {
					fail(err)
				}
				files = append(files, f)
			}
			tp, err := (&types.Config{Importer: imp}).Check(p.ImportPath, fset, files, nil)
			if err != nil {
				fail(err)
			}
			implPkgs = append(implPkgs, tp)
		}
	}
	var implTypes []types.Type
	for _, p := range implPkgs {
		for _, name := range p.Scope().Names() {
			if tn, ok := p.Scope().Lookup(name).(*types.TypeName); ok && !tn.IsAlias() {
				if _, isIface := tn.Type().Underlying().(*types.Interface); !isIface {
					implTypes = append(implTypes, tn.Type(), types.NewPointer(tn.Type()))
				}
			}
		}
	}

	var lines []string
	for _, dir := range dirs {
		abs, err := filepath.Abs(dir)
		if err != nil {
			fail(err)
		}
		p, ok := byDir[realpath(abs)]
		if !ok {
			fail(fmt.Errorf("%s: пакет не найден", dir))
		}
		pkg := load(p)
		prefix := filepath.ToSlash(dir) + ": "
		for _, l := range describe(pkg, implTypes) {
			lines = append(lines, prefix+l)
		}
	}
	sort.Strings(lines)
	for i, l := range lines {
		if i == 0 || l != lines[i-1] {
			fmt.Println(l)
		}
	}
}

// Каталог в аргументах — путь от текущего каталога; go list понимает его только с ./ или ../.
func patterns(dirs []string) []string {
	out := make([]string, len(dirs))
	for i, d := range dirs {
		if filepath.IsAbs(d) || strings.HasPrefix(d, "./") || strings.HasPrefix(d, "../") {
			out[i] = d
		} else {
			out[i] = "./" + d
		}
	}
	return out
}

// go list -export собирает пакеты; ошибка сборки — с текстом компилятора: например, код проекта
// не реализует изменившийся интерфейс.
func list(args []string) ([]listed, error) {
	cmd := exec.Command("go", append([]string{"list", "-e", "-export", "-deps", "-json=ImportPath,Dir,Export,GoFiles,DepOnly,Error"}, args...)...)
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	out, err := cmd.Output()
	if err != nil {
		return nil, fmt.Errorf("go list: %v\n%s", err, stderr.String())
	}
	var pkgs []listed
	var broken []string
	dec := json.NewDecoder(bytes.NewReader(out))
	for {
		var p listed
		if err := dec.Decode(&p); errors.Is(err, io.EOF) {
			break
		} else if err != nil {
			return nil, err
		}
		if p.Error != nil {
			broken = append(broken, fmt.Sprintf("%s: %s", p.ImportPath, p.Error.Err))
		}
		pkgs = append(pkgs, p)
	}
	if len(broken) > 0 || stderr.Len() > 0 {
		return nil, fmt.Errorf("пакеты не собираются:\n%s%s", strings.Join(broken, "\n"), stderr.String())
	}
	return pkgs, nil
}

// Каталог без символических ссылок: runtime проекта лежит в node_modules по ссылке.
func realpath(dir string) string {
	if r, err := filepath.EvalSymlinks(dir); err == nil {
		return r
	}
	return dir
}

func fail(err error) {
	fmt.Fprintln(os.Stderr, err)
	os.Exit(1)
}

func describe(pkg *types.Package, implTypes []types.Type) []string {
	q := func(p *types.Package) string {
		if p == pkg {
			return ""
		}
		return p.Name()
	}
	ts := func(t types.Type) string { return types.TypeString(t, q) }
	// Сигнатура без имён параметров: переименование параметра клиенту не мешает.
	sig := func(s *types.Signature) string {
		tuple := func(t *types.Tuple, variadic bool) []string {
			var out []string
			for i := range t.Len() {
				typ := t.At(i).Type()
				if variadic && i == t.Len()-1 {
					out = append(out, "..."+ts(typ.(*types.Slice).Elem()))
				} else {
					out = append(out, ts(typ))
				}
			}
			return out
		}
		tp := ""
		if s.TypeParams().Len() > 0 {
			var ps []string
			for i := range s.TypeParams().Len() {
				p := s.TypeParams().At(i)
				ps = append(ps, p.Obj().Name()+" "+ts(p.Constraint()))
			}
			tp = "[" + strings.Join(ps, ", ") + "]"
		}
		res := tuple(s.Results(), false)
		r := ""
		switch {
		case len(res) == 1:
			r = " " + res[0]
		case len(res) > 1:
			r = " (" + strings.Join(res, ", ") + ")"
		}
		return tp + "(" + strings.Join(tuple(s.Params(), s.Variadic()), ", ") + ")" + r
	}

	var out []string
	scope := pkg.Scope()
	for _, name := range scope.Names() {
		obj := scope.Lookup(name)
		if !obj.Exported() {
			continue
		}
		switch o := obj.(type) {
		case *types.Func:
			out = append(out, fmt.Sprintf("func %s%s", name, sig(o.Signature())))
		case *types.Var:
			out = append(out, fmt.Sprintf("var %s %s", name, ts(o.Type())))
		case *types.Const:
			out = append(out, fmt.Sprintf("const %s %s = %s", name, ts(o.Type()), o.Val().ExactString()))
		case *types.TypeName:
			out = append(out, typeLines(pkg, o, ts, sig, implTypes)...)
		}
	}
	return out
}

func typeLines(pkg *types.Package, o *types.TypeName, ts func(types.Type) string, sig func(*types.Signature) string, implTypes []types.Type) []string {
	name := o.Name()
	t := o.Type()
	if named, ok := types.Unalias(t).(*types.Named); ok && !o.IsAlias() && named.TypeParams().Len() > 0 {
		var params []string
		for i := range named.TypeParams().Len() {
			p := named.TypeParams().At(i)
			params = append(params, p.Obj().Name()+" "+ts(p.Constraint()))
		}
		name += "[" + strings.Join(params, ", ") + "]"
	}
	// Псевдоним — по его цели: цепочка псевдонимов раскрыта, тип из другого пакета — с путём пакета.
	// TypeString самого псевдонима печатает его имя («Record = Record») и не видит смены цели.
	target := func() string {
		return types.TypeString(types.Unalias(t), func(p *types.Package) string {
			if p == pkg {
				return ""
			}
			return p.Path()
		})
	}
	var out []string
	switch u := t.Underlying().(type) {
	case *types.Interface:
		head := "type " + name + " interface"
		if o.IsAlias() {
			head = "type " + name + " = " + target()
		}
		out = append(out, head)
		var all []string
		for i := range u.NumMethods() {
			m := u.Method(i)
			l := m.Name() + sig(m.Signature())
			all = append(all, l)
			if m.Exported() {
				out = append(out, fmt.Sprintf("interface %s.%s", o.Name(), l))
			}
		}
		// Реализует код проекта — состав методов целиком: новый метод тоже несовместим.
		for _, it := range implTypes {
			if types.Implements(it, u) {
				sort.Strings(all)
				out = append(out, fmt.Sprintf("implemented %s {%s}", o.Name(), strings.Join(all, "; ")))
				break
			}
		}
		return out
	case *types.Struct:
		if o.IsAlias() {
			out = append(out, "type "+name+" = "+target())
		} else {
			out = append(out, "type "+name+" struct")
		}
		out = append(out, fieldLines(pkg, o.Name(), t, u, ts)...)
	default:
		if o.IsAlias() {
			out = append(out, "type "+name+" = "+target())
		} else {
			out = append(out, "type "+name+" "+ts(u))
		}
	}
	out = append(out, methodLines(o.Name(), t, sig)...)
	return out
}

// Поля, доступные через значение типа, включая поднятые из встроенных структур.
func fieldLines(pkg *types.Package, owner string, t types.Type, s *types.Struct, ts func(types.Type) string) []string {
	names := map[string]bool{}
	var walk func(s *types.Struct, depth int)
	walk = func(s *types.Struct, depth int) {
		if depth > 16 {
			return
		}
		for i := range s.NumFields() {
			f := s.Field(i)
			names[f.Name()] = true
			if f.Embedded() {
				ft := f.Type()
				if p, ok := ft.(*types.Pointer); ok {
					ft = p.Elem()
				}
				if es, ok := ft.Underlying().(*types.Struct); ok {
					walk(es, depth+1)
				}
			}
		}
	}
	walk(s, 0)
	var out []string
	for n := range names {
		if !token.IsExported(n) {
			continue
		}
		obj, index, _ := types.LookupFieldOrMethod(t, true, pkg, n)
		f, ok := obj.(*types.Var)
		if !ok {
			continue // скрыто методом или неоднозначно
		}
		tag := ""
		if len(index) == 1 {
			if tg := strings.TrimSpace(ownTag.ReplaceAllString(s.Tag(index[0]), "")); tg != "" {
				tag = " " + fmt.Sprintf("%q", tg)
			}
		}
		out = append(out, fmt.Sprintf("field %s.%s %s%s", owner, n, ts(f.Type()), tag))
	}
	return out
}

// Методы значения — «T.M», методы только указателя — «*T.M»: перенос метода на указатель
// убирает строку значения.
func methodLines(owner string, t types.Type, sig func(*types.Signature) string) []string {
	var out []string
	value := types.NewMethodSet(t)
	for i := range value.Len() {
		if m := value.At(i).Obj().(*types.Func); m.Exported() {
			out = append(out, fmt.Sprintf("method %s.%s%s", owner, m.Name(), sig(m.Signature())))
		}
	}
	if _, isPtr := t.Underlying().(*types.Pointer); isPtr {
		return out
	}
	ptr := types.NewMethodSet(types.NewPointer(t))
	for i := range ptr.Len() {
		m := ptr.At(i).Obj().(*types.Func)
		if m.Exported() && value.Lookup(m.Pkg(), m.Name()) == nil {
			out = append(out, fmt.Sprintf("method *%s.%s%s", owner, m.Name(), sig(m.Signature())))
		}
	}
	return out
}
