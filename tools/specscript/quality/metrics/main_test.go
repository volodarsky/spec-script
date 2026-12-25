package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestScan(t *testing.T) {
	dir := t.TempDir()
	body := "{ if a && b { a = false }; for b { break }; switch { case a: b = true; default: b = false }; a=b; b=a; return a }"
	for name, src := range map[string]string{
		"zz_one.go":      "func One(a,b bool) bool " + body + "\nfunc A() int { return 1 }",
		"zz_two.go":      "func Two(a,b bool) bool /* комментарий */ " + body + "\nfunc B() int { return 1 }",
		"impl.go":        "не читаем",
		"zz_one_test.go": "не читаем",
	} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte("package probe\n"+src), 0600); err != nil {
			t.Fatal(err)
		}
	}
	m, err := scan(dir)
	if err != nil {
		t.Fatal(err)
	}
	if len(m.functions) != 4 || m.functions[0].complexity != 5 || m.functions[2].complexity != 1 {
		t.Fatal(m.functions)
	}
	if len(m.bodies) != 1 {
		t.Fatal(m.bodies)
	}
	for _, g := range m.bodies {
		if len(g) != 2 {
			t.Fatal(g)
		}
	}
}

func TestLimits(t *testing.T) {
	dir := t.TempDir()
	src := `package probe
func Flat(a bool) int { if a { return 1 } else if !a { return 2 } else { return 3 } }
func Deep(xs []int) { for _, x := range xs { if x > 0 { func() { switch x { case 1: } }() } } }
func InCond(a bool) { if func() bool { if a { return a }; return !a }() { return } }
`
	if err := os.WriteFile(filepath.Join(dir, "zz_a.go"), []byte(src), 0600); err != nil {
		t.Fatal(err)
	}
	m, err := scan(dir)
	if err != nil {
		t.Fatal(err)
	}
	got := map[string]int{}
	for _, f := range m.functions {
		got[f.where[strings.LastIndex(f.where, " ")+1:]] = f.nesting
	}
	if got["Flat"] != 1 || got["Deep"] != 4 || got["InCond"] != 2 {
		t.Fatal(got)
	}
	for _, c := range []struct{ complexity, nesting, want int }{{4, 4, 0}, {4, 3, 1}, {3, 4, 1}, {0, 0, 0}} {
		over, err := exceeding(dir, c.complexity, c.nesting)
		if err != nil || len(over) != c.want {
			t.Errorf("%+v: %v %v", c, over, err)
		}
	}
	if _, err := exceeding(t.TempDir(), 1, 1); err == nil {
		t.Error("пустой каталог прошёл проверку")
	}
}

func TestPart(t *testing.T) {
	for path, want := range map[string]string{
		"domain/zz_a.go": "generated", "tests/zz_a_test.go": "generatedTests", "tests/zz_kit.go": "generatedTests",
		"impl/effects.go": "handwritten", "cmd/app/main.go": "handwritten", "impl/effects_test.go": "",
		"third_party/specscript/kit/a.go": "runtime", "third_party/other/a.go": "", "go.mod": "",
	} {
		if got := part(path); got != want {
			t.Errorf("%s: %q, нужно %q", path, got, want)
		}
	}
}

// Методы разных типов с одним именем не сливаются, в том числе у обобщённых типов.
func TestReceiver(t *testing.T) {
	dir := t.TempDir()
	src := "package probe\ntype A struct{}\ntype B[T any] struct{}\nfunc (A) input() {}\nfunc (*B[T]) input() {}\nfunc input() {}\n"
	if err := os.WriteFile(filepath.Join(dir, "zz_a.go"), []byte(src), 0600); err != nil {
		t.Fatal(err)
	}
	m, err := scan(dir)
	if err != nil {
		t.Fatal(err)
	}
	got := map[string]bool{}
	for _, f := range m.functions {
		got[f.where[strings.LastIndex(f.where, " ")+1:]] = true
	}
	if !got["A.input"] || !got["B.input"] || !got["input"] {
		t.Fatal(got)
	}
}
