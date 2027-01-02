package filert

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/hex"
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
	"time"
	"unicode"

	"specdev/specscript/specrt"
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
	ErrEmpty  error = &problem{"файл пустой", "FileEmpty", http.StatusUnprocessableEntity}
	ErrType   error = &problem{"содержимое файла не того вида, который принимается", "FileTypeNotAllowed", http.StatusUnsupportedMediaType}
	// ErrSlow — клиент замолчал или передаёт слишком медленно; ErrCut — передача оборвалась или форма не закончена.
	ErrSlow error = &problem{"файл передаётся слишком медленно", "UploadTimeout", http.StatusRequestTimeout}
	ErrCut  error = &problem{"передача файла оборвалась", "UploadInterrupted", http.StatusBadRequest}
)

// Accept — какой файл принять. Кто вправе его приложить, решает вызывающий — до Receive.
type Accept struct {
	Op, Owner, Purpose string // как в Request
	Resource           string // как в Request
	Match              string // условие If-Match: с другим повтор — ErrOpTaken
	Generation         int64  // как в Request
	Field              string // поле формы; по умолчанию file
	Max                int64  // предел в байтах; обязателен
	// Types — что принимается: вид по содержимому (http.DetectContentType, без параметров) → Content-Type для хранения; пуст — тот же.
	// Что назвал клиент, не учитывается. Офисный файл по содержимому — application/zip: книга ли это Excel, проверяет Verify.
	Types map[string]string
	// Verify — своя проверка содержимого до записи в хранилище (разбор книги, антивирус); файл отдан с начала. nil — не нужна.
	Verify func(f io.ReadSeeker) error
	// Begin вызывается, когда дошли до файла, но ещё не читали его: input — поле формы input, если оно было перед файлом (не больше
	// мегабайта), name — имя файла. Ошибка — отказ без приёма содержимого. nil — не нужно.
	Begin func(input []byte, name string) error
	// Ready вызывается, когда файл принят и проверен, но ещё не записан в хранилище: у u есть имя, вид, размер и сумма. nil — не нужно.
	Ready func(u Upload) error
	// Writer — ответ этого запроса: с ним у передачи есть срок (ErrSlow) — 30 секунд без новых байтов и в целом не медленнее 16 КБ/с.
	// nil — срока нет. Обёртка над ответом должна отдавать настоящий через Unwrap: без этого срок не поставить.
	Writer http.ResponseWriter
	idle   time.Duration // тесты; 0 — 30 секунд
}

// Receive принимает файл из multipart/form-data: пишет его во временный файл, проверяет размер и вид, затем Reserve и Send.
// Дальше вызывающий выполняет команду и в её транзакции — Bind. Повтор запроса с тем же Op, файлом и полем input возвращает ту же
// загрузку (Ref заполнен — операция выполнена), с другими — ErrOpTaken: чтобы это узнать, файл читается целиком.
func (s *Uploads) Receive(r *http.Request, a Accept) (Upload, error) {
	if a.Max <= 0 || len(a.Types) == 0 {
		return Upload{}, errors.New("filert: нужны Max и Types")
	}
	body := &paced{ReadCloser: r.Body, idle: or(a.idle, 30*time.Second), end: time.Now().Add(time.Minute + time.Duration(a.Max>>14)*time.Second)}
	if a.Writer != nil {
		body.c = http.NewResponseController(a.Writer)
	}
	r.Body = http.MaxBytesReader(nil, body, a.Max+1<<20) // форма вокруг файла — не больше мегабайта
	part, input, err := filePart(r, or(a.Field, "file"))
	if err != nil {
		return Upload{}, tooLarge(err)
	}
	name := cleanName(part.FileName())
	if a.Begin != nil {
		if err := a.Begin(input, name); err != nil {
			return Upload{}, err
		}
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
	_, _ = io.Copy(io.Discard, r.Body) // конец формы: дальше срок передачи не нужен
	body.done()
	if c.Size == 0 {
		return Upload{}, ErrEmpty
	}
	if c.Type, err = contentType(tmp, c.Size, a.Types); err != nil {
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
	if a.Ready != nil {
		if err := a.Ready(Upload{Name: name, Object: Object{Content: c}}); err != nil {
			return Upload{}, err
		}
	}
	u, err := s.Reserve(r.Context(), Request{Resource: a.Resource, Op: a.Op, Owner: a.Owner, Purpose: a.Purpose, Name: name, Content: c, Input: Fingerprint(input), Match: strings.TrimSpace(a.Match), Generation: a.Generation})
	if err != nil || u.Ref != "" {
		return u, err
	}
	if _, err := tmp.Seek(0, io.SeekStart); err != nil {
		return u, err
	}
	return s.Send(r.Context(), u, tmp)
}

// filePart — часть формы с файлом и поле input, если оно стояло перед ней.
func filePart(r *http.Request, field string) (*multipart.Part, []byte, error) {
	form, err := r.MultipartReader()
	if err != nil {
		return nil, nil, ErrNoFile
	}
	var input []byte
	for {
		p, err := form.NextPart()
		if errors.Is(err, io.EOF) {
			return nil, nil, ErrNoFile
		}
		if err != nil {
			return nil, nil, err
		}
		if p.FormName() == field && p.FileName() != "" {
			return p, input, nil
		}
		if p.FormName() == "input" {
			if input, err = io.ReadAll(io.LimitReader(p, 1<<20+1)); err != nil { // длиннее не примет specrt.DecodeBytes
				return nil, nil, err
			}
		}
	}
}

func tooLarge(err error) error {
	var m *http.MaxBytesError
	if errors.As(err, &m) {
		return ErrTooLarge
	}
	if errors.Is(err, io.ErrUnexpectedEOF) && !errors.Is(err, ErrCut) {
		return fmt.Errorf("%w: %w", ErrCut, err)
	}
	return err
}

// paced — тело запроса со сроком: без него замолчавший клиент держал бы соединение и временный файл сколько угодно.
type paced struct {
	io.ReadCloser
	c    *http.ResponseController
	idle time.Duration
	end  time.Time
}

func (p *paced) Read(b []byte) (int, error) {
	if p.c != nil {
		at := time.Now().Add(p.idle)
		if p.end.Before(at) {
			at = p.end
		}
		_ = p.c.SetReadDeadline(at)
	}
	n, err := p.ReadCloser.Read(b)
	switch {
	case err == nil || errors.Is(err, io.EOF):
	case errors.Is(err, os.ErrDeadlineExceeded):
		err = fmt.Errorf("%w: %w", ErrSlow, err)
	default:
		err = fmt.Errorf("%w: %w", ErrCut, err)
	}
	return n, err
}

func (p *paced) done() {
	if p.c != nil {
		_ = p.c.SetReadDeadline(time.Time{})
	}
}

// Fingerprint — отпечаток параметров запроса (JSON): порядок полей и пробелы не важны, числа сравниваются как записаны. Пустой объект
// и отсутствие параметров — одно и то же.
func Fingerprint(input []byte) string {
	b := bytes.TrimSpace(specrt.CanonicalJSON(input))
	if len(b) == 0 || string(b) == "null" || string(b) == "{}" {
		return ""
	}
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])
}

// matchPrint — начало отпечатка с условием If-Match: загрузки до 1.113 его не хранили.
const matchPrint = "m1:"

// withMatch добавляет к отпечатку параметров условие If-Match. Без условия отпечаток прежний.
func withMatch(input, match string) string {
	if match == "" {
		return input
	}
	sum := sha256.Sum256([]byte(strconv.Itoa(len(input)) + ":" + input + match))
	return matchPrint + hex.EncodeToString(sum[:])
}

// withGeneration ставит перед отпечатком номер создания записи; без номера отпечаток прежний. Разбирает его cutGeneration.
func withGeneration(input string, g int64) string {
	if g == 0 {
		return input
	}
	return "g" + strconv.FormatInt(g, 10) + ":" + input
}

func cutGeneration(stored string) (g int64, input string) {
	if head, rest, ok := strings.Cut(stored, ":"); ok && strings.HasPrefix(head, "g") {
		if g, err := strconv.ParseInt(head[1:], 10, 64); err == nil {
			return g, rest
		}
	}
	return 0, stored
}

// office — виды документов Office: по содержимому это архив, а что внутри — говорит каталог.
var office = map[string]string{
	"word/": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
	"xl/":   "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
	"ppt/":  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
}

// officeType — вид документа Office; архив без его устройства — пусто.
func officeType(f io.ReaderAt, size int64) string {
	z, err := zip.NewReader(f, size)
	if err != nil {
		return ""
	}
	kind, listed := "", false
	for _, x := range z.File {
		listed = listed || x.Name == "[Content_Types].xml"
		if dir, _, ok := strings.Cut(x.Name, "/"); ok && kind == "" {
			kind = office[dir+"/"]
		}
	}
	if !listed {
		return ""
	}
	return kind
}

func contentType(f io.ReaderAt, size int64, types map[string]string) (string, error) {
	head := make([]byte, 512)
	n, err := f.ReadAt(head, 0)
	if err != nil && !errors.Is(err, io.EOF) {
		return "", err
	}
	seen, _, _ := strings.Cut(http.DetectContentType(head[:n]), ";")
	if seen == "application/zip" {
		if doc := officeType(f, size); doc != "" {
			if keep, ok := types[doc]; ok {
				return or(keep, doc), nil
			}
		}
	}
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

// pacedWriter — ответ со сроком: клиент, который перестал читать, соединение не держит.
type pacedWriter struct {
	io.Writer
	c *http.ResponseController
}

func (p *pacedWriter) Write(b []byte) (int, error) {
	_ = p.c.SetWriteDeadline(time.Now().Add(30 * time.Second))
	return p.Writer.Write(b)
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
		out := &pacedWriter{Writer: w, c: http.NewResponseController(w)}
		if _, err := io.Copy(out, body); err == nil {
			_ = out.c.SetWriteDeadline(time.Time{})
		}
	}
	return nil
}
