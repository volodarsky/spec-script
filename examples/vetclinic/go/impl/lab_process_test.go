package impl

import (
	"bytes"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
	"time"

	"specdev/vetclinic/domain"
)

// Настоящий процесс сервиса (cmd/vetclinic) и управляемая лаборатория. Процесс убит, пока лаборатория обрабатывает заявку: после
// перезапуска исход неизвестен, второй заявки нет, пока врач не нажмёт «Отправить снова», — и у неё прежний ключ.
func TestLabProcess(t *testing.T) {
	c := newLabClinic(t)
	bin := filepath.Join(t.TempDir(), "vetclinic")
	if out, err := exec.CommandContext(t.Context(), "go", "build", "-o", bin, "../cmd/vetclinic").CombinedOutput(); err != nil {
		t.Fatalf("сборка: %v\n%s", err, out)
	}
	hold := make(chan struct{})
	c.lab.mu.Lock()
	c.lab.hold = hold
	c.lab.mu.Unlock()

	_, kill := startService(t, bin, c.lab.URL)
	c.waitOrder()
	kill()
	c.want("процесс убит во время запроса", domain.LabOrderStatusWaiting, 1)
	c.lab.mu.Lock()
	c.lab.hold = nil
	c.lab.mu.Unlock()
	close(hold)

	// срок обращения — 5 минут; тест его не ждёт
	if _, err := c.up.DB.Exec(t.Context(), "UPDATE external_calls SET lease_until = now()"); err != nil {
		t.Fatal(err)
	}
	api, kill := startService(t, bin, c.lab.URL)
	c.becomes(domain.LabOrderStatusUnclear)
	c.want("после перезапуска", domain.LabOrderStatusUnclear, 1)

	r, err := http.NewRequestWithContext(t.Context(), http.MethodPost, api+"/lab-orders/"+c.id+"/resend", nil)
	if err != nil {
		t.Fatal(err)
	}
	r.Header.Set("X-Actor", "Vet")
	r.Header.Set("X-Actor-Id", "1001")
	resp, err := http.DefaultClient.Do(r)
	if err != nil {
		t.Fatal(err)
	}
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatal("отправить снова:", resp.Status)
	}
	kill() // следующий обход — через 10 с; у нового процесса он сразу
	startService(t, bin, c.lab.URL)
	c.becomes(domain.LabOrderStatusAccepted)
	c.want("отправлена снова", domain.LabOrderStatusAccepted, 2)
	if c.lab.keys[0] == "" || c.lab.keys[0] != c.lab.keys[1] {
		t.Error("ключ заявки сменился:", c.lab.keys)
	}
}

// startService запускает сервис и ждёт, пока он начнёт отвечать; kill — без корректной остановки.
func startService(t *testing.T, bin, lab string) (api string, kill func()) {
	t.Helper()
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	addr := l.Addr().String()
	_ = l.Close()
	var log bytes.Buffer
	cmd := exec.Command(bin)
	// только своё: чужие VET_* и S3 из окружения сюда не попадают
	cmd.Env = []string{"PATH=" + os.Getenv("PATH"), "HOME=" + t.TempDir(), "VET_DATABASE_URL=" + os.Getenv("SPEC_PG_URL"), "VET_HTTP_ADDR=" + addr, "VET_DEV_HEADERS=1", "VET_LAB_URL=" + lab}
	cmd.Stdout, cmd.Stderr = &log, &log
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	kill = func() { _ = cmd.Process.Kill(); _ = cmd.Wait() }
	t.Cleanup(kill)
	for end := time.Now().Add(15 * time.Second); ; time.Sleep(20 * time.Millisecond) {
		if c, err := net.Dial("tcp", addr); err == nil {
			_ = c.Close()
			return "http://" + addr + "/api/v1", kill
		}
		if time.Now().After(end) {
			kill()
			t.Fatalf("сервис не запустился:\n%s", log.String())
		}
	}
}

// becomes ждёт статуса направления: обход идёт в другом процессе.
func (c *labClinic) becomes(status domain.LabOrderStatus) {
	c.t.Helper()
	for end := time.Now().Add(10 * time.Second); c.st.LabOrder(c.id).Status != status; time.Sleep(20 * time.Millisecond) {
		if time.Now().After(end) {
			c.t.Fatalf("статус %s; ждали %s", c.st.LabOrder(c.id).Status, status)
		}
	}
}
