package impl

import (
	"time"

	"specdev/specscript/filert"
)

// ConsentKeep — сколько хранить согласие на операцию с дня, как его приложили: три года, один из них бывает високосным.
const ConsentKeep = (3*365 + 1) * 24 * time.Hour

// Files — срок хранения по хранилищам (app.Options.Files): снимки и анализы — пока они есть в приёме, согласия — три года.
func Files(up *filert.Uploads) { up.Spaces["consents"].Keep = ConsentKeep }
