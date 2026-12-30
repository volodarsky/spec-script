package specrt

import (
	"net/http"
	"regexp"
	"strings"
)

var routeParam = regexp.MustCompile(`\{[^}]*\}`)

// Registered — есть ли в mux маршрут с этим методом и путём ("/cases/{id}/plan"). Имена параметров не важны; маршрут без
// метода годится: он принимает любой. Общий обработчик «/» или «/files/» за маршрут не считается.
func Registered(mux *http.ServeMux, method, path string) bool {
	probe := routeParam.ReplaceAllStringFunc(path, func(p string) string {
		if p == "{$}" {
			return ""
		}
		return "specscript-probe"
	})
	r, err := http.NewRequest(method, probe, nil)
	if err != nil {
		return false
	}
	_, pattern := mux.Handler(r)
	i := strings.IndexByte(pattern, '/') // «GET host/путь»: метод и имя узла — до первой косой черты
	return i >= 0 && routeParam.ReplaceAllString(pattern[i:], "{}") == routeParam.ReplaceAllString(path, "{}")
}
