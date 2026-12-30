package impl

import (
	"slices"
	"testing"

	"specdev/vetclinic/api"
	"specdev/vetclinic/domain"
)

// Что владелец питомца может сделать сам. Новая роль у команды или пропавший маршрут — решение, а не случайность: список меняют вместе с ним.
func TestOwnerOperations(t *testing.T) {
	want := []string{
		"Owner.UpdateContacts POST /api/v1/owners/{id}/update-contacts",
		"Owner.AddPet POST /api/v1/owners/{id}/add-pet",
		"Pet.UpdatePet POST /api/v1/pets/{id}/update",
		"Appointment.Request POST /api/v1/appointments/request",
		"Appointment.Cancel POST /api/v1/appointments/{id}/cancel",
	}
	var got []string
	for _, op := range api.Operations() {
		info, ok := api.FindOperation(op)
		if !ok {
			t.Fatal("нет в каталоге:", op)
		}
		if !slices.Contains(info.Actors, string(domain.RoleOwner)) {
			continue
		}
		if !info.Public {
			t.Error("команда владельца без маршрута:", op)
		}
		for _, in := range info.Inputs {
			if in.Kind == "http" {
				got = append(got, string(op)+" "+in.Method+" "+in.Path)
			}
		}
	}
	for _, x := range got {
		if !slices.Contains(want, x) {
			t.Error("открылось владельцу:", x)
		}
	}
	for _, x := range want {
		if !slices.Contains(got, x) {
			t.Error("больше недоступно владельцу:", x)
		}
	}
}
