package stand

import (
	"fmt"
	"slices"
	"strings"
	"testing"

	"specdev/specscript/specrt"
	"specdev/stand/api"
	"specdev/stand/domain"
	"specdev/stand/impl"
)

// registry — прежний прикладной реестр функций: имя в настройках прав → команда и роли. «Import» — переименованная функция:
// её имя осталось в сохранённых настройках. «Register» — без публичного маршрута, но в настройках есть.
type function struct {
	op    api.Operation
	roles []string
}

func registry() map[string]function {
	return map[string]function{
		"CreateDoc": {api.OpCreate, []string{"Author"}}, "Import": {api.OpCreate, []string{"Author"}},
		"RenameDoc": {api.OpRename, []string{"Author"}}, "AttachScan": {api.OpAttach, []string{"Author"}},
		"ApproveDoc": {api.OpApprove, []string{"Chief"}}, "EraseDoc": {api.OpErase, []string{"Author"}},
		"Register": {api.OpRegister, []string{"System"}},
	}
}

// audit сверяет реестр с каталогом; расхождение называет операцию.
func audit(reg map[string]function) (out []string) {
	seen := map[api.Operation]bool{}
	for name, f := range reg {
		info, ok := api.FindOperation(f.op)
		if !ok {
			out = append(out, fmt.Sprintf("%s: операции %s нет в каталоге", name, f.op))
			continue
		}
		seen[f.op] = true
		for _, r := range f.roles {
			if !slices.Contains(info.Actors, r) {
				out = append(out, fmt.Sprintf("%s: роль %s, которой модель не даёт %s", name, r, f.op))
			}
		}
	}
	for _, op := range api.Operations() {
		if !seen[op] {
			out = append(out, fmt.Sprintf("операции %s нет в реестре", op))
		}
	}
	slices.Sort(out)
	return out
}

func TestCatalog(t *testing.T) {
	if bad := audit(registry()); len(bad) != 0 {
		t.Error(bad)
	}
	for _, op := range api.Operations() {
		i, _ := api.FindOperation(op)
		t.Logf("%s | роли %v | %+v", op, i.Actors, i.Inputs)
	}
	// контрольные нарушения
	wide, lost := registry(), registry()
	wide["RenameDoc"] = function{api.OpRename, []string{"Author", "Chief"}}
	delete(lost, "ApproveDoc")
	for want, reg := range map[string]map[string]function{"Chief, которой модель не даёт Doc.Rename": wide, "Doc.Approve нет в реестре": lost} {
		if bad := audit(reg); len(bad) != 1 || !strings.Contains(bad[0], want) {
			t.Errorf("ждали «%s»: %v", want, bad)
		}
	}
}

// TestShadow — решения прежнего механизма и policy на одинаковых входах, без выполнения команд. В журнал — операция, версия и решения.
func TestShadow(t *testing.T) {
	s := newStand(t)
	legacy := func(off map[string]bool, q specrt.Question) bool { // прежний механизм: запрещена функция — запрещена команда
		for name, f := range registry() {
			if string(f.op) == q.Operation && off[name+"/"+string(q.Role)] {
				return false
			}
		}
		return true
	}
	policy, compared := impl.Access(s.db), 0
	for version, off := range []map[string]bool{{}, {"ApproveDoc/Chief": true}, {"Import/Author": true}, {"CreateDoc/Author": true, "EraseDoc/Author": true}} {
		s.sql("DELETE FROM disabled")
		for name := range off { // перенос прежних настроек: имя функции → полное имя команды
			fn, role, _ := strings.Cut(name, "/")
			s.sql("INSERT INTO disabled VALUES ($1, $2) ON CONFLICT DO NOTHING", string(registry()[fn].op), role)
		}
		var qs []specrt.Question
		for _, op := range api.Operations() {
			for _, role := range []domain.Role{domain.RoleAuthor, domain.RoleChief} {
				qs = append(qs, specrt.Question{Operation: string(op), Role: string(role), ActorID: "x"})
			}
		}
		now, err := policy(t.Context(), qs)
		if err != nil {
			t.Fatal(err)
		}
		for i, q := range qs {
			compared++
			if was := legacy(off, q); was != now[i] {
				t.Errorf("версия %d, %s, %s: прежний %v, policy %v", version, q.Operation, q.Role, was, now[i])
			}
		}
	}
	t.Log("сравнено решений:", compared)
}
