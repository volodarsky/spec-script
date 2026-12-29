package filert

import (
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
)

// Хранилищ несколько: файл кладётся, выдаётся, защищается и убирается в своём; срок хранения — свой у каждого.
func TestSpaces(t *testing.T) {
	b := setup(t)
	docs, pics := b.mem, &Mem{}
	b.up.Store, b.up.Keep, b.up.Spaces = nil, 0, map[string]*Space{"docs": {Store: docs, Keep: time.Hour}, "pics": {Store: pics}}
	b.must(b.up.Check(b.ctx))
	put := func(op, resource string) Upload {
		t.Helper()
		r := b.request(op)
		r.Resource = resource
		u, err := b.up.Reserve(b.ctx, r)
		b.must(err)
		u, err = b.up.Send(b.ctx, u, strings.NewReader("файл"))
		b.must(err)
		b.must(pgx.BeginFunc(b.ctx, b.up.DB, func(tx pgx.Tx) error { return b.up.Bind(b.ctx, tx, u.ID, "u1", "docs", "d1") }))
		u, err = b.up.Get(b.ctx, u.ID)
		b.must(err)
		return u
	}
	sweep := func() {
		t.Helper()
		for {
			more, err := b.up.Sweep(b.ctx)
			b.must(err)
			if !more {
				return
			}
		}
	}
	count := func(what string, d, p int) {
		t.Helper()
		if len(docs.Objects()) != d || len(pics.Objects()) != p {
			t.Errorf("%s: %d и %d, ждали %d и %d", what, len(docs.Objects()), len(pics.Objects()), d, p)
		}
	}
	doc, pic := put("1", "docs"), put("2", "pics")
	count("положили", 1, 1)
	if doc.Resource != "docs" || pic.Resource != "pics" || doc.KeepUntil == nil || pic.KeepUntil != nil {
		t.Errorf("срок хранения — только у docs: %+v %+v", doc, pic)
	}
	for _, u := range []Upload{doc, pic} {
		w := httptest.NewRecorder()
		if err := b.up.ServeFile(w, httptest.NewRequest("GET", "/", nil), "d1", u.ID, []string{u.ID}); err != nil || w.Body.String() != "файл" {
			t.Errorf("выдача из %s: %v %q", u.Resource, err, w.Body)
		}
	}
	sweep()
	if u, _ := b.up.Get(b.ctx, doc.ID); u.State != Protected {
		t.Errorf("docs: %s", u.State)
	}
	if u, _ := b.up.Get(b.ctx, pic.ID); u.State != Bound {
		t.Errorf("pics: %s", u.State)
	}
	b.must(pgx.BeginFunc(b.ctx, b.up.DB, func(tx pgx.Tx) error { return ReleaseGone(b.ctx, tx, "d1", []string{doc.ID, pic.ID}, nil) }))
	if left, err := b.up.Backlog(b.ctx); err != nil || left.Waiting != 1 || left.Orphans != 0 {
		t.Errorf("ждёт уборки только pics: %+v %v", left, err)
	}
	sweep()
	count("отвязали: docs держит срок", 1, 0)

	// брошенная загрузка убирается из своего хранилища
	r := b.request("3")
	r.Resource = "pics"
	u, err := b.up.Reserve(b.ctx, r)
	b.must(err)
	_, err = b.up.Send(b.ctx, u, strings.NewReader("файл"))
	b.must(err)
	r.Resource = "docs"
	_, err = b.up.Reserve(b.ctx, r)
	b.want("тот же ключ, другое хранилище", err, ErrOpTaken)
	_, err = b.up.DB.Exec(b.ctx, "UPDATE file_uploads SET expires_at = now() - interval '1 second' WHERE id = $1", u.ID)
	b.must(err)
	count("до уборки", 1, 1)
	sweep()
	count("брошенную убрали", 1, 0)

	for _, name := range []string{"", "other"} {
		r := b.request("4")
		r.Resource = name
		if _, err := b.up.Reserve(b.ctx, r); err == nil || !strings.Contains(err.Error(), "есть: docs, pics") {
			t.Errorf("хранилище «%s»: %v", name, err)
		}
	}
}

// Одно хранилище ↔ несколько: сервис не запускается, пока не ясно, где лежат прежние файлы.
func TestSpacesCheck(t *testing.T) {
	b := setup(t)
	wants := func(what, text string) {
		t.Helper()
		if err := b.up.Check(b.ctx); text == "" && err != nil || text != "" && (err == nil || !strings.Contains(err.Error(), text)) {
			t.Errorf("%s: %v, ждали «%s»", what, err, text)
		}
	}
	exec := func(sql string) {
		t.Helper()
		_, err := b.up.DB.Exec(b.ctx, sql)
		b.must(err)
	}
	// таблица 1.98: столбца нет, и одному хранилищу он не нужен
	exec("ALTER TABLE file_uploads DROP COLUMN resource")
	wants("прежняя таблица", "")
	b.must(b.load("1", "d1", ""))
	if u, err := b.up.ByOp(b.ctx, "u1", "1"); err != nil || u.Resource != "" {
		t.Errorf("%+v %v", u, err)
	}
	two := map[string]*Space{"docs": {Store: b.mem}, "pics": {Store: &Mem{}}}
	b.up.Spaces = two
	wants("Store вместе со Spaces", "у каждого своё")
	b.up.Store, b.up.Keep = nil, 0
	wants("нужен столбец", "нужна миграция")
	exec(Schema)
	wants("прежние строки", "не названо хранилище")
	exec("UPDATE file_uploads SET resource = 'docs' WHERE resource = ''")
	wants("названо", "")
	b.up.Spaces = map[string]*Space{"pics": two["pics"], "other": {Store: &Mem{}}}
	wants("хранилище убрали", "файлы хранилища «docs»")
	b.up.Spaces, b.up.Store = nil, b.mem
	wants("все файлы в одном", "")
	exec("INSERT INTO file_uploads (id, op, owner, purpose, name, key, size, sha256, content_type, state, expires_at, resource) VALUES ('x', 'x', 'u1', 'docs', 'x', 'x', 1, 'x', 'x', 'bound', now(), 'pics')")
	wants("файлы в двух, а хранилище одно", "в разных хранилищах")
}
