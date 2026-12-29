import "@specdev/specscript";

using SpecScript;

namespace VetClinic;

// ====================== Справочники ======================

/** Вид животного. Коды задаёт модель; интервал прививок по виду ведёт администратор сети. */
@label("Вид животного")
@dictionary("dict_species", Actor.Admin, SpeciesAttrs)
enum Species {
  @label("собака") @dictionaryValue(#{ vaccinationIntervalDays: 365 }) Dog,
  @label("кошка") @dictionaryValue(#{ vaccinationIntervalDays: 365 }) Cat,
  @label("птица") @dictionaryValue(#{ vaccinationIntervalDays: 180 }) Bird,
  @label("грызун") @dictionaryValue(#{ vaccinationIntervalDays: 180 }) Rodent,
}

/** Свойства вида животного. */
@label("Вид животного")
model SpeciesAttrs {
  /** Через сколько дней после прививки делается следующая. Значение модели — начальное, дальше его меняет администратор сети. */
  @label("интервал прививок, дней") @editable vaccinationIntervalDays: int32;
}

/** Порода: значения добавляет администратор сети. Код — латиницей: labrador, maine_coon. */
@label("Порода")
@dictionary("dict_breed", Actor.Admin)
@codePattern("^[a-z][a-z0-9_]*$")
model Breed {
  /** Для какого вида животного порода. */
  @label("вид животного") species: Species;
}

/** Позиция прейскуранта — услуга клиники: осмотр, прививка, анализ. Цена — в копейках. */
@label("Услуга")
@dictionary("dict_service", Actor.Admin)
@codePattern("^[a-z][a-z0-9_]*$")
model PriceItem {
  @label("цена, коп.") price: Money;

  /** Операция: без подписанного согласия владельца её в приёме не отметить. Не указано — согласие не нужно. */
  @label("нужно согласие") needsConsent?: boolean;

  /** Анализ, который делает внешняя лаборатория: в приёме его отмечают направлением. Не указано — обычная услуга. */
  @label("делает лаборатория") labTest?: boolean;
}

/** Диагноз — значения добавляет администратор сети. Код — латиницей: otitis, dermatitis. */
@label("Диагноз")
@dictionary("dict_diagnosis", Actor.Admin)
@codePattern("^[a-z][a-z0-9_]*$")
model Diagnosis {}

/** Вакцина — значения добавляет администратор сети. Код — латиницей: rabies, dhpp. */
@label("Вакцина")
@dictionary("dict_vaccine", Actor.Admin)
@codePattern("^[a-z][a-z0-9_]*$")
model Vaccine {}

/** Препарат, который дают на приёме. Цена — за единицу: мл, шт. Код — латиницей: meloxicam, ketamine. */
@label("Препарат")
@dictionary("dict_drug", Actor.Admin)
@codePattern("^[a-z][a-z0-9_]*$")
model Drug {
  @label("единица") unit: string;
  @label("цена за единицу, коп.") price: Money;
}
