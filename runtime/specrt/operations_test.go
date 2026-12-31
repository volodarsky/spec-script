package specrt

import "testing"

func TestOperationFinder(t *testing.T) {
	find := OperationFinder([]byte(`{"version":1,"operations":{"A.B":{"actors":["Clerk"],"public":true,"inputs":[{"kind":"http","method":"POST","path":"/x"},{"kind":"new"}],"params":{"n":{"type":"int64","source":"client"}},"later":1}}}`))
	a, ok := find("A.B")
	if !ok || a.ID != "A.B" || len(a.Inputs) != 2 || a.Params["n"].Source != "client" {
		t.Fatalf("%+v", a)
	}
	a.Actors[0], a.Inputs[0].Path = "System", "/y"
	delete(a.Params, "n")
	if b, _ := find("A.B"); b.Actors[0] != "Clerk" || b.Inputs[0].Path != "/x" || len(b.Params) != 1 {
		t.Errorf("правка копии видна другим: %+v", b)
	}
	if _, ok := find("A.C"); ok {
		t.Error("нет такой команды")
	}
}
