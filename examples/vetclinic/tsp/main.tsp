import "@specdev/specscript";
import "./dictionaries.tsp";
import "./staff.tsp";
import "./calendar.tsp";
import "./clinic.tsp";
import "./owner.tsp";
import "./pet.tsp";
import "./appointment.tsp";
import "./visit.tsp";
import "./lab.tsp";
import "./stock.tsp";
import "./vaccination.tsp";
import "./invoice.tsp";

using SpecScript;

/** Ветеринарная клиника: филиалы и персонал, владельцы и питомцы, запись на приём, приём, прививки, счета. */
namespace VetClinic;

/** Кто действует в системе. */
@label("Роль")
enum Actor {
  @label("владелец питомца") Owner,
  @label("администратор регистратуры") Receptionist,
  @label("врач") Vet,
  @label("медсестра") Nurse,
  @label("управляющий филиалом") Manager,
  @label("администратор сети") Admin,
  @label("система") System,
}
