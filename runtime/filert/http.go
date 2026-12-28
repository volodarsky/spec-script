package filert

import (
	"errors"
	"fmt"
	"io"
	"mime"
	"mime/multipart"
	"net/http"
	"os"
	"path"
	"strconv"
	"strings"
	"unicode"
)

// problem — ошибка с кодом ответа HTTP (specrt.Status).
type problem struct {
	text, code string
	status     int
}

func (p *problem) Error() string             { return p.text }
func (p *problem) HTTPStatus() (int, string) { return p.status, p.code }

// Ошибки приёма файла.
var (
	ErrNoFile error = &problem{"в запросе нет файла", "FileMissing", http.StatusBadRequest}
	ErrType   error = &problem{"содержимое файла не того вида, который принимается", "FileTypeNotAllowed", http.StatusUnsupportedMediaType}
)

// Accept — какой файл принять. Кто вправе его приложить, решает вызывающий — до Receive.
type Accept struct {
	Op, Owner, Purpose string // как в Request
	Field              string // поле формы; по умолчанию file
	Max                int64  // предел в байтах; обязателен
	// Types — что принимается: вид по содержимому (http.DetectContentType, без параметров) → Content-Type для хранения; пуст — тот же.
	// Что назвал клиент, не учитывается. Офисный файл по содержимому — application/zip: книга ли это Excel, проверяет Verify.
	Types map[string]string
	// Verify — своя проверка содержимого до записи в хранилище (разбор книги, антивирус); файл отдан с начала. nil — не нужна.
	Verify func(f io.ReadSeeker) error
}

// Receive принимает файл из multipart/form-data: пишет его во временный файл, проверяет размер и вид, затем Reserve и Send.
// Дальше вызывающий выполняет команду и в её транзакции — Bind. Повтор запроса с тем же Op возвращает ту же загрузку.
func (s *Uploads) Receive(r *http.Request, a Accept) (Upload, error) {
	if a.Max <= 0 || len(a.Types) == 0 {
		return Upload{}, errors.New("filert: нужны Max и Types")
	}
	r.Body = http.MaxBytesReader(nil, r.Body, a.Max+1<<20) // форма вокруг файла — не больше мегабайта
	part, err := filePart(r, or(a.Field, "file"))
	if err != nil {
		return Upload{}, tooLarge(err)
	}
	tmp, err := os.CreateTemp("", "upload-*")
	if err != nil {
		return Upload{}, err
	}
	defer func() { _ = tmp.Close(); _ = os.Remove(tmp.Name()) }()
	c, err := Describe(io.TeeReader(part, tmp), a.Max, "")
	if err != nil {
		return Upload{}, tooLarge(err)
	}
	if c.Type, err = contentType(tmp, a.Types); err != nil {
		return Upload{}, err
	}
	if a.Verify != nil {
		if _, err := tmp.Seek(0, io.SeekStart); err != nil {
			return Upload{}, err
		}
		if err := a.Verify(tmp); err != nil {
			return Upload{}, err
		}
	}
	u, err := s.Reserve(r.Context(), Request{Op: a.Op, Owner: a.Owner, Purpose: a.Purpose, Name: cleanName(part.FileName()), Content: c})
	if err != nil {
		return u, err
	}
	if _, err := tmp.Seek(0, io.SeekStart); err != nil {
		return u, err
	}
	return s.Send(r.Context(), u, tmp)
}

func filePart(r *http.Request, field string) (*multipart.Part, error) {
	form, err := r.MultipartReader()
	if err != nil {
		return nil, ErrNoFile
	}
	for {
		p, err := form.NextPart()
		if errors.Is(err, io.EOF) {
			return nil, ErrNoFile
		}
		if err != nil {
			return nil, err
		}
		if p.FormName() == field && p.FileName() != "" {
			return p, nil
		}
	}
}

func tooLarge(err error) error {
	var m *http.MaxBytesError
	if errors.As(err, &m) {
		return ErrTooLarge
	}
	return err
}

func contentType(f io.ReaderAt, types map[string]string) (string, error) {
	head := make([]byte, 512)
	n, err := f.ReadAt(head, 0)
	if err != nil && !errors.Is(err, io.EOF) {
		return "", err
	}
	seen, _, _ := strings.Cut(http.DetectContentType(head[:n]), ";")
	keep, ok := types[seen]
	if !ok || n == 0 {
		return "", fmt.Errorf("%w: %s", ErrType, seen)
	}
	return or(keep, seen), nil
}

// cleanName — имя от клиента: без каталогов и управляющих знаков, не длиннее 200 знаков (расширение остаётся).
func cleanName(name string) string {
	name = strings.Map(func(r rune) rune {
		if unicode.IsControl(r) || r == unicode.ReplacementChar || unicode.Is(unicode.Bidi_Control, r) { // смена направления письма прячет расширение
			return -1
		}
		return r
	}, path.Base(strings.ReplaceAll(name, `\`, "/")))
	if name == "" || name == "." || name == ".." || name == "/" {
		return "file"
	}
	if r := []rune(name); len(r) > 200 {
		ext := []rune(path.Ext(name))
		if len(ext) > 20 {
			ext = nil
		}
		name = string(r[:200-len(ext)]) + string(ext)
	}
	return name
}

// Serve отдаёт файл загрузки через сервис: ту версию, которую проверили. Права проверяет вызывающий — на каждый запрос.
// Ошибка возвращается, только пока ответ не начат; обрыв посередине клиент видит по Content-Length.
func Serve(w http.ResponseWriter, r *http.Request, s Store, u Upload) error {
	body, o, err := s.Get(r.Context(), u.Key, u.Version)
	if err != nil {
		return err
	}
	defer func() { _ = body.Close() }()
	h := w.Header()
	h.Set("Content-Type", or(u.Type, "application/octet-stream"))
	h.Set("Content-Length", strconv.FormatInt(o.Size, 10))
	h.Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": u.Name})) // не открывать в браузере: внутри может быть скрипт
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Cache-Control", "private, no-store")
	if r.Method != http.MethodHead {
		_, _ = io.Copy(w, body)
	}
	return nil
}
