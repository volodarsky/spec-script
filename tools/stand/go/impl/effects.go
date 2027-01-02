// Package impl — код, который модель не описывает: эффекты команд (порты *Effects из domain/core/zz_ports.go),
// внешние системы, алгоритмы. Пишется руками (агентом).
package impl

import "specdev/stand/domain"

// Effects — реализация эффектов всех агрегатов.
func Effects() domain.Effects { return domain.Effects{} }
