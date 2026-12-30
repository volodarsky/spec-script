package impl

import (
	"fmt"
	"strings"
	"sync"
	"testing"
	"time"

	"specdev/specscript/specrt"
	"specdev/vetclinic/domain"
	"specdev/vetclinic/pg"
)

// Запись переносят на праздник, пока управляющий снимает отметку «работаем»: либо перенос отказан, либо регистратура узнала о записи.
func TestCalendarRescheduleWhileClosing(t *testing.T) {
	f := newClinicFiles(t)
	other := domain.NewService(f.st, pg.NewIDs(f.st.DB()), Effects())
	svc := domain.NewService(f.st, pg.NewIDs(f.st.DB()), Effects())
	desk, manager := domain.Actor{Role: domain.RoleReceptionist, ID: "3001"}, domain.Actor{Role: domain.RoleManager, ID: "4001"}
	cal := domain.SampleCalendar(domain.CalendarStatusActive)
	cal.Years, cal.Holidays = nil, nil
	const rounds = 25
	for i := range rounds {
		day := time.Now().AddDate(0, 0, 10+i).Format(time.DateOnly)
		cal.Holidays = append(cal.Holidays, day)
		if y := day[:4]; !strings.Contains(strings.Join(cal.Years, " "), y) {
			cal.Years = append(cal.Years, y)
		}
	}
	f.st.PutCalendar(cal)
	refused, moved := 0, 0
	for i, day := range cal.Holidays {
		if _, err := svc.WorkOnHoliday(t.Context(), manager, "msk_center", domain.WorkOnHolidayInput{Day: day}); err != nil {
			t.Fatal(err)
		}
		a := domain.SampleAppointment(domain.AppointmentStatusConfirmed)
		a.ID, a.Number = fmt.Sprint(500+i), fmt.Sprintf("ПР-2026-%05d", 500+i)
		a.StartsAt = specrt.AtTime(time.Now().AddDate(0, 0, 60+i).Format(time.DateOnly), "12:00", domain.TimeZone)
		f.st.PutAppointment(a)
		var moveErr, closeErr error
		var wg sync.WaitGroup
		wg.Go(func() {
			_, moveErr = svc.Reschedule(t.Context(), desk, a.ID, domain.RescheduleInput{StartsAt: specrt.AtTime(day, "12:00", domain.TimeZone), VetID: "1001"})
		})
		wg.Go(func() {
			time.Sleep(time.Duration(i%5) * 2 * time.Millisecond) // порядок бывает любым
			_, closeErr = other.CloseOnHoliday(t.Context(), manager, "msk_center", domain.CloseOnHolidayInput{Day: day})
		})
		wg.Wait()
		if closeErr != nil {
			t.Fatal(closeErr)
		}
		told := f.one(fmt.Sprintf(`SELECT count(*) FROM notification WHERE text LIKE '%%%s%%'`, day))
		switch {
		case moveErr != nil && told == 0:
			refused++
		case moveErr == nil && told == 1:
			moved++
		default:
			t.Fatalf("%s: перенос — %v, уведомлений %d", day, moveErr, told)
		}
	}
	t.Logf("отказов %d, переносов с уведомлением %d", refused, moved)
}
