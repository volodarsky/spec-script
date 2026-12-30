package specrt

import (
	"net/http"
	"testing"
)

func TestRegistered(t *testing.T) {
	mux := http.NewServeMux()
	none := func(http.ResponseWriter, *http.Request) {}
	mux.HandleFunc("PUT /cases/{case}/plan", none)
	mux.HandleFunc("/import", none)
	mux.HandleFunc("GET /files/{path...}", none)
	mux.HandleFunc("GET /cases/{id}", none)
	mux.HandleFunc("/", none)
	for _, c := range []struct {
		method, path string
		want         bool
	}{
		{"PUT", "/cases/{id}/plan", true},
		{"POST", "/cases/{id}/plan", false}, // другой метод ушёл бы в общий обработчик
		{"POST", "/import", true},
		{"GET", "/files/{path...}", true},
		{"GET", "/cases/{id}", true},
		{"GET", "/cases/{id}/plan", false},
		{"POST", "/lost", false},
	} {
		if got := Registered(mux, c.method, c.path); got != c.want {
			t.Errorf("%s %s: %v, а нужно %v", c.method, c.path, got, c.want)
		}
	}
}
