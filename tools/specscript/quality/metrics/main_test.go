package main

import (
	"os"
	"path/filepath"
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
