package impl_test

// id стёртой записи занят снова (@delete("hard"), id из модели): что делают запросы, которые касались прежней записи.

import (
	"strings"
	"testing"

	"specdev/specscript/filert"
	"specdev/specscript/specrt"
)

func (p *papers) json(path, key, match, body string) reply {
	p.t.Helper()
	p.match = match
	defer func() { p.match = "" }()
	return p.do("POST", path, "7", key, "application/json", strings.NewReader(body))
}

func TestReusedID(t *testing.T) {
	p := newPapers(t)
	defer func() { _ = p.stop() }()
	const old, fresh = `{"code":"red","title":"старая","words":["а","б"],"color":"#f00"}`, `{"code":"red","title":"старая","words":[],"color":"#0f0"}`
	a := p.json("/tags", "c1", "", old)
	was := a.Get("ETag")
	if b := p.json("/tags/red/erase", "e1", was, ""); a.code != 201 || b.code != 204 {
		t.Fatal(a.code, a.body, b.code, b.body)
	}
	if b := p.json("/tags", "c1", "", old); b.code != 404 {
		t.Error("повтор создания, записи нет:", b.code, b.body)
	}
	// код и уникальное название свободны, список слов — свой
	n := p.json("/tags", "c2", "", fresh)
	if n.code != 201 || n.Get("ETag") == was || strings.Contains(n.body, "б") {
		t.Fatal("новая запись:", n.code, n.body, n.Get("ETag"), was)
	}
	facts := "SELECT (SELECT count(*) FROM tag) * 100 + (SELECT count(*) FROM outbox WHERE name = 'TagErased') * 10 + (SELECT count(*) FROM journal WHERE outcome = 'ok')"
	p.count("запись, событие и три команды", facts, 113)
	if b := p.json("/tags/red/erase", "e1", was, ""); b.code != 204 || b.Get(specrt.ReplayedHeader) != "true" {
		t.Error("повтор удаления — ответ о прежнем:", b.code, b.body)
	}
	if b := p.json("/tags/red/erase", "e2", was, ""); b.code != 412 {
		t.Error("новый запрос с версией прежней записи:", b.code, b.body)
	}
	// повтор создания ничего не создаёт и отвечает записью, которая под этим id сейчас: её участник видит и так
	if b := p.json("/tags", "c1", "", old); b.code != 201 || b.Get(specrt.ReplayedHeader) != "true" || !strings.Contains(b.body, "#0f0") {
		t.Error("повтор создания:", b.code, b.body)
	}
	p.count("старые запросы ничего не изменили", facts, 113)
	if b := p.json("/tags/red/erase", "e3", n.Get("ETag"), ""); b.code != 204 {
		t.Error("своя версия подходит:", b.code, b.body)
	}
}

// Документ стёрт, пока его файл проверяли: команда отклонена сразу, и запись с тем же id чужой файл не получит.
func TestEraseWhileChecked(t *testing.T) {
	p := newPapers(t)
	defer func() { _ = p.stop() }()
	d, other := p.send("/papers", "7", "", `{"title":"старый"}`, "1.pdf", contract), p.send("/papers", "7", "", `{"title":"другой"}`, "2.pdf", contract)
	const png = "\x89PNG\r\n\x1a\nпозже"
	wait := func(id, key, data string) reply {
		t.Helper()
		b := p.send("/papers/"+id+"/set-preview", "7", key, "", "1.png", data)
		if b.code != 202 {
			t.Fatal(b.code, b.body)
		}
		return b
	}
	decide := func(id string) error {
		t.Helper()
		u, err := p.up.Get(t.Context(), id)
		if err != nil {
			t.Fatal(err)
		}
		return p.up.Decide(t.Context(), id, u.Version, filert.Clean())
	}
	gone, passed, kept := wait(d.ID, "k1", png), wait(d.ID, "k2", png+"2"), wait(other.ID, "k3", png+"3")
	if _, err := p.up.DB.Exec(t.Context(), "UPDATE file_checks SET state = 'passed', next_at = now() + interval '1 hour' WHERE upload_id = $1", passed.ID); err != nil {
		t.Fatal(err)
	}
	if b := p.json("/papers/"+d.ID+"/erase", "", "", ""); b.code != 204 {
		t.Fatal(b.code, b.body)
	}
	if _, err := p.up.DB.Exec(t.Context(), `INSERT INTO paper (id, status, title, author_id, original_file_id, original_file_name, original_content_type, original_size)
OVERRIDING SYSTEM VALUE VALUES ($1::bigint, 'Draft', 'новый', '8', 'x', 'x', 'x', 1)`, d.ID); err != nil {
		t.Fatal(err)
	}
	_ = decide(gone.ID) // ответ проверки пришёл поздно
	if err := decide(kept.ID); err != nil {
		t.Fatal(err)
	}
	for _, x := range []reply{gone, passed} {
		if b := p.outcome(x.ID); b.State != filert.Refused || b.Note != "NotFound" {
			t.Error("стёрт:", b.body)
		}
	}
	if b := p.outcome(kept.ID); b.State != filert.Applied {
		t.Error("другой документ:", b.body)
	}
	p.count("у новой записи файла нет", "SELECT count(*) FROM paper WHERE preview_file_id IS NOT NULL", 1)
}

// Стереть запрещено настройкой: запись, файл и события прежние, в журнале — только отказ.
func TestEraseForbidden(t *testing.T) {
	rules := &setting{}
	p := newPapers(t, rules.ask)
	defer func() { _ = p.stop() }()
	d := p.send("/papers", "7", "", `{"title":"договор"}`, "1.pdf", contract)
	const facts = "SELECT (SELECT count(*) FROM paper) * 100 + (SELECT count(*) FROM file_uploads WHERE state IN ('bound', 'protected') AND released_at IS NULL) * 10 + (SELECT count(*) FROM outbox)"
	rules.set(nil, "Paper.ErasePaper")
	if b := p.json("/papers/"+d.ID+"/erase", "e1", "", ""); b.code != 403 || b.Error != "OperationDisabled" {
		t.Error(b.code, b.body)
	}
	p.count("ничего не изменилось", facts, 110)
	p.count("отказ в журнале", "SELECT count(*) FROM journal WHERE command = 'ErasePaper' AND outcome = 'OperationDisabled'", 1)
	rules.set(nil)
	if b := p.json("/papers/"+d.ID+"/erase", "e1", "", ""); b.code != 204 {
		t.Error("отказ ключ не занял:", b.code, b.body)
	}
	p.count("стёрт, файл отвязан", facts, 0)
}

// Тело со строгими списками разбирает себя само, но поле, названное дважды, видно и в нём: отказ — до команды и до ключа.
func TestTagRepeatedField(t *testing.T) {
	p := newPapers(t)
	defer func() { _ = p.stop() }()
	for _, body := range []string{`{"code":"red","title":"A","Title":"B","words":[],"color":"#f00"}`, `{"code":"red","Title":"B","title":"A","words":[],"color":"#f00"}`,
		`{"code":"red","title":"A","words":["a"],"Words":[],"color":"#f00"}`} {
		if a := p.json("/tags", "key", "", body); a.code != 400 || !strings.Contains(a.body, "InvalidInput") || !strings.Contains(a.body, "jsonRepeated") {
			t.Errorf("%s: %d %s", body, a.code, a.body)
		}
	}
	p.count("меток", "SELECT count(*) FROM tag WHERE id = 'red'", 0)
	if a := p.json("/tags", "key", "", `{"code":"red","Title":"A","words":[],"color":"#f00"}`); a.code != 201 {
		t.Errorf("исправленный запрос с тем же ключом: %d %s", a.code, a.body)
	}
}
