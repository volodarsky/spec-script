// Убранные декораторы. Объявлены, чтобы прежняя запись давала ошибку с готовой заменой, а не «неизвестный декоратор»,
// и чтобы specscript migrate decorators мог собрать прежнюю модель. Замены — src/retired-decorators.ts.
import "./specscript.js";

namespace SpecScript;

/** Убран (1.25): @idKey("text", #{ column: "…" }) или @idKey("number", #{ column: "…" }). */
extern dec ownKey(target: unknown, column: valueof string, kind?: valueof "text" | "number");

/** Убран (1.25): @idKey("uuid", #{ surrogate: true }). */
extern dec externalId(target: unknown);

/** Убран (1.25): @invariant("id", "условие", #{ database: true }). */
extern dec check(target: unknown, id: valueof string, expr: valueof string);
