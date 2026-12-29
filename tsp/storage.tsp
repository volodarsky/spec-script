// SpecScript.Storage — явное описание таблиц, когда правила вывода реляционной модели (src/rel.ts) не подходят.
// Описывается в отдельном файле (tsp/storage.tsp), подключается профилем: storage.models.
// Доменная модель о хранении не знает.

import "./specscript.js";

using TypeSpec.Reflection;

namespace SpecScript.Storage;

/**
 * Таблица агрегата вместо выведенной по правилам. Свойства модели — колонки (имя свойства = имя колонки).
 * Колонка берёт значение из поля агрегата с тем же именем в snake_case (dueDate -> due_date),
 * иначе — из поля, указанного в @field. Каждое поле агрегата должно попасть ровно в одну колонку;
 * список, для которого колонки нет, хранится дочерней таблицей по правилам.
 * Тип колонки: string, int64, boolean, plainDate (для enum и ссылок — string). Необязательность — как у поля.
 */
extern dec table(target: Model, aggregate: Model, name: valueof string);

/** Поле агрегата для колонки; вложенное — через точку: "customer.name". */
extern dec field(target: ModelProperty, path: valueof string);

/** Список или структура целиком в одной колонке jsonb (тип свойства — unknown). */
extern dec json(target: ModelProperty);

/** Колонки нет в домене: значение задаёт база (DEFAULT), код её не читает и не пишет. Тип может быть utcDateTime. */
extern dec dbDefault(target: ModelProperty, sql: valueof string);

/** Индекс по колонкам (имена колонок). Можно несколько. */
extern dec index(target: Model, ...columns: valueof string[]);
