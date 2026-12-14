#pragma once
#include <ArduinoJson.h>

#include <algorithm>
#include <cctype>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <string>

#include "CatalogAdditions.hpp"
#include "ControlLimits.hpp"
#include "HardwarePins.hpp"
#include "IllustrationCatalog.hpp"
#include "PumpWiring.hpp"

namespace cocktail {
constexpr size_t MAX_CONFIG_BYTES = 32768;
inline bool validId(const std::string& id) {
  if (id.empty() || id.length() > 64) {
    return false;
  }
  for (char c : id) {
    if (!(c >= 'a' && c <= 'z') && !(c >= '0' && c <= '9') && c != '-') {
      return false;
    }
  }
  return true;
}
inline bool text(JsonVariantConst value, size_t maxCharacters, bool allowEmpty = false) {
  if (!value.is<const char*>()) {
    return false;
  }
  const unsigned char* start = reinterpret_cast<const unsigned char*>(value.as<const char*>());
  size_t count = 0;
  bool nonBlank = false;
  for (const unsigned char* p = start; *p;) {
    unsigned char lead = *p;
    int bytes = lead < 0x80             ? 1
                : (lead & 0xE0) == 0xC0 ? 2
                : (lead & 0xF0) == 0xE0 ? 3
                : (lead & 0xF8) == 0xF0 ? 4
                                        : 0;
    if (!bytes) {
      return false;
    }
    for (int i = 1; i < bytes; i++) {
      if (!p[i] || (p[i] & 0xC0) != 0x80) {
        return false;
      }
    }
    count += bytes == 4 ? 2 : 1;
    if (lead > 0x20) {
      nonBlank = true;
    }
    p += bytes;
  }
  return count <= maxCharacters && (allowEmpty || nonBlank);
}
inline bool number(JsonVariantConst value, double minimum, double maximum) {
  return value.is<double>() && std::isfinite(value.as<double>()) && value.as<double>() >= minimum &&
         value.as<double>() <= maximum;
}
inline std::string foldedName(const char* value) {
  std::string result = value ? value : "";
  while (!result.empty() && static_cast<unsigned char>(result.front()) <= 0x20) {
    result.erase(0, 1);
  }
  while (!result.empty() && static_cast<unsigned char>(result.back()) <= 0x20) {
    result.pop_back();
  }
  for (size_t i = 0; i < result.size(); i++) {
    auto c = static_cast<unsigned char>(result[i]);
    if (c >= 'A' && c <= 'Z') {
      result[i] += 'a' - 'A';
    }
    if (c == 0xC3 && i + 1 < result.size()) {
      auto next = static_cast<unsigned char>(result[i + 1]);
      if (next >= 0x80 && next <= 0x9E && next != 0x97) {
        result[i + 1] = static_cast<char>(next + 0x20);
      }
    }
  }
  return result;
}
inline bool validTimestamp(JsonVariantConst value) {
  if (value.isNull()) {
    return true;
  }
  if (!text(value, 24) || strlen(value.as<const char*>()) != 24) {
    return false;
  }
  const char* s = value.as<const char*>();
  if (s[4] != '-' || s[7] != '-' || s[10] != 'T' || s[13] != ':' || s[16] != ':' || s[19] != '.' ||
      s[23] != 'Z') {
    return false;
  }
  for (int i = 0; i < 23; i++) {
    if (i != 4 && i != 7 && i != 10 && i != 13 && i != 16 && i != 19 &&
        (s[i] < '0' || s[i] > '9')) {
      return false;
    }
  }
  int y, m, d, h, minute, second, ms;
  if (std::sscanf(s, "%4d-%2d-%2dT%2d:%2d:%2d.%3dZ", &y, &m, &d, &h, &minute, &second, &ms) != 7 ||
      y < 1970 || m < 1 || m > 12 || h > 23 || minute > 59 || second > 59) {
    return false;
  }
  int days[] = {31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31};
  if (y % 4 == 0 && (y % 100 != 0 || y % 400 == 0)) {
    days[1] = 29;
  }
  return d >= 1 && d <= days[m - 1];
}
inline JsonObjectConst pumpSettings(JsonVariantConst pumps, int number) {
  for (JsonObjectConst pump : pumps.as<JsonArrayConst>()) {
    if (pump["number"] == number) {
      return pump;
    }
  }
  return JsonObjectConst();
}
inline void addLibraryRecipe(JsonDocument& next, JsonObject recipe, JsonObjectConst addition) {
  const auto revision = addition["revision"].as<uint32_t>();
  JsonObject existing;
  for (JsonObject candidate : next["recipes"].as<JsonArray>()) {
    if (foldedName(candidate["name"].as<const char*>()) ==
        foldedName(recipe["name"].as<const char*>())) {
      existing = candidate;
      break;
    }
  }
  if (!existing.isNull() && revision > 1) {
    return;
  }
  JsonArray doses = recipe["ingredients"].as<JsonArray>();
  for (JsonObject dose : doses) {
    std::string sourceId = dose["liquid"].as<const char*>();
    JsonObjectConst ingredient = addition["ingredients"][sourceId];
    std::string id;
    for (JsonPairConst item : next["liquids"].as<JsonObjectConst>()) {
      if (foldedName(item.value()["name"].as<const char*>()) ==
          foldedName(ingredient["name"].as<const char*>())) {
        id = item.key().c_str();
        break;
      }
    }
    if (id.empty()) {
      id = sourceId;
      for (int suffix = 2; !next["liquids"][id].isNull(); suffix++) {
        id = sourceId + "-" + std::to_string(suffix);
      }
      next["liquids"][id].set(ingredient);
    }
    dose["liquid"] = id;
  }
  const std::string sourceFamily = recipe["family"].as<const char*>();
  const char* familyName = nullptr;
  for (JsonObjectConst category : addition["categories"].as<JsonArrayConst>()) {
    if (category["id"] == sourceFamily) {
      familyName = category["name"].as<const char*>();
      break;
    }
  }
  if (!familyName) {
    return;
  }
  std::string family;
  for (JsonObjectConst category : next["categories"].as<JsonArrayConst>()) {
    if (foldedName(category["name"].as<const char*>()) == foldedName(familyName)) {
      family = category["id"].as<const char*>();
      break;
    }
  }
  if (family.empty()) {
    family = sourceFamily;
    for (int suffix = 2;; suffix++) {
      bool occupied = false;
      for (JsonObjectConst category : next["categories"].as<JsonArrayConst>()) {
        if (category["id"] == family) {
          occupied = true;
        }
      }
      if (!occupied) {
        break;
      }
      family = sourceFamily + "-" + std::to_string(suffix);
    }
    JsonObject category = next["categories"].add<JsonObject>();
    category["id"] = family;
    category["name"] = familyName;
  }
  recipe["family"] = family;
  if (!existing.isNull()) {
    recipe["id"] = existing["id"];
    for (JsonPair item : recipe) {
      existing[item.key()].set(item.value());
    }
  } else {
    std::string base = recipe["id"].as<const char*>(), id = base;
    for (int suffix = 2;; suffix++) {
      bool occupied = false;
      for (JsonObjectConst candidate : next["recipes"].as<JsonArrayConst>()) {
        if (candidate["id"] == id) {
          occupied = true;
        }
      }
      if (!occupied) {
        break;
      }
      id = base + "-" + std::to_string(suffix);
    }
    recipe["id"] = id;
    if (revision > 1) {
      next["recipes"].as<JsonArray>().add(recipe);
      return;
    }
    JsonDocument reordered;
    JsonArray ordered = reordered.to<JsonArray>();
    int index = 0;
    for (JsonObjectConst candidate : next["recipes"].as<JsonArrayConst>()) {
      if (index++ == 4) {
        ordered.add(recipe);
      }
      ordered.add(candidate);
    }
    if (index <= 4) {
      ordered.add(recipe);
    }
    next["recipes"].set(ordered);
  }
}

inline void updateFactoryPumpAssignments(JsonDocument& doc, JsonObjectConst assignments) {
  if (assignments.isNull() || doc["pumps"].size() != 4) {
    return;
  }
  const auto liquids = doc["liquids"].as<JsonObject>();
  for (JsonPairConst assignment : assignments) {
    const JsonObjectConst liquid = liquids[assignment.key()].as<JsonObjectConst>();
    const auto pump = liquid["pump"];
    if (liquid["name"] != assignment.value()["name"] || pump.isUnbound() ||
        pump != assignment.value()["before"]) {
      return;
    }
  }
  for (JsonPair liquid : liquids) {
    if (!liquid.value()["pump"].isNull() && assignments[liquid.key()].isNull()) {
      return;
    }
  }
  for (JsonPairConst assignment : assignments) {
    liquids[assignment.key()]["pump"].set(assignment.value()["after"]);
  }
}

inline bool updateLibrary(JsonDocument& doc) {
  if (doc["version"] != 3 || !doc["liquids"].is<JsonObject>() || !doc["recipes"].is<JsonArray>() ||
      !doc["categories"].is<JsonArray>()) {
    return false;
  }
  JsonDocument additions;
  if (deserializeJson(additions, LIBRARY_ADDITIONS_JSON)) {
    return false;
  }
  const auto current = doc["libraryRevision"].as<uint32_t>();
  if (current >= additions[additions.size() - 1]["revision"].as<uint32_t>()) {
    return false;
  }
  JsonDocument next = doc;
  for (JsonObject addition : additions.as<JsonArray>()) {
    if (current < addition["revision"].as<uint32_t>()) {
      const JsonArray recipes = addition["recipes"].as<JsonArray>();
      for (JsonObject recipe : recipes) {
        addLibraryRecipe(next, recipe, addition);
      }
      updateFactoryPumpAssignments(next, addition["pumpAssignments"].as<JsonObjectConst>());
      next["libraryRevision"] = addition["revision"];
    }
  }
  if (next.overflowed() || next["liquids"].size() > 120 || next["recipes"].size() > 100 ||
      next["categories"].size() > 32 || measureJson(next) > MAX_CONFIG_BYTES) {
    return false;
  }
  doc = std::move(next);
  return true;
}
inline bool upgradeDefaultPumpWiring(JsonDocument& doc) {
  const auto pumps = doc["pumps"].as<JsonArrayConst>();
  bool pending = false;
  for (JsonObjectConst pump : pumps) {
    const int number = pump["number"].as<int>();
    if (!pump["number"].is<int>() || number < 1 || number > hw::PUMP_SLOTS) {
      return false;
    }
    pending |= pump["wiring"].isUnbound() && hw::DEFAULT_PUMP_ENABLE[number - 1] >= 0;
  }
  PumpWiringMap current;
  const char* reason = nullptr;
  if (!pending || !decodePumpWiring(pumps, current, reason)) {
    return false;
  }
  JsonDocument next = doc;
  if (next.overflowed()) {
    return false;
  }
  bool changed = false;
  for (JsonObject pump : next["pumps"].as<JsonArray>()) {
    const int index = pump["number"].as<int>() - 1;
    const int enable = hw::DEFAULT_PUMP_ENABLE[index];
    if (enable < 0 || !pump["wiring"].isUnbound()) {
      continue;
    }
    const bool free = std::none_of(current.begin(), current.end(), [enable](const PumpWiring& pin) {
      return pin.in1 == enable || pin.in2 == enable || pin.enable == enable;
    });
    // Rendre le profil explicite même en cas de conflit pour garder les GPIO au prochain démarrage.
    JsonObject wiring = pump["wiring"].to<JsonObject>();
    wiring["driver"] = free ? "l298n" : "drv8871";
    wiring["in1"] = current[index].in1;
    wiring["in2"] = current[index].in2;
    if (free) {
      wiring["channel"] = hw::DEFAULT_PUMP_CHANNEL[index] == 'A' ? "A" : "B";
      wiring["enable"] = enable;
    }
    if (measureJson(next) > MAX_CONFIG_BYTES) {
      pump.remove("wiring");
      continue;
    }
    changed = true;
    if (free) {
      current[index].enable = enable;
    }
  }
  if (!changed || next.overflowed()) {
    return false;
  }
  doc = std::move(next);
  return true;
}
inline bool upgradeConfig(JsonDocument& doc) {
  bool changed = false;
  if (doc["version"] == 2 && doc["pumps"].is<JsonArray>() && doc["pumps"].size() == 4) {
    int number = 1;
    for (JsonObject pump : doc["pumps"].as<JsonArray>()) {
      pump["number"] = number++;
    }
    for (JsonPair pair : doc["liquids"].as<JsonObject>()) {
      if (pair.value()["inCupboard"].isUnbound()) {
        pair.value()["inCupboard"] = false;
      }
    }
    for (JsonObject recipe : doc["recipes"].as<JsonArray>()) {
      if (recipe["illustration"].isUnbound()) {
        recipe["illustration"] = defaultIllustrationFor(recipe["id"].as<const char*>());
      }
    }
    doc["version"] = 3;
    changed = true;
  }
  if (doc["version"] == 3 && doc["pumps"].is<JsonArray>()) {
    for (JsonObject pump : doc["pumps"].as<JsonArray>()) {
      if (pump["returnToBottle"].isUnbound()) {
        pump["returnToBottle"] = true;
        changed = true;
      }
    }
  }
  if (doc["version"] == 3 && doc["massToleranceGrams"].isUnbound()) {
    doc["massToleranceGrams"] = static_cast<double>(limits::DEFAULT_MASS_TOLERANCE_G);
    changed = true;
  }
  if (doc["version"] == 3) {
    changed |= upgradeDefaultPumpWiring(doc);
  }
  return updateLibrary(doc) || changed;
}
inline bool validateConfig(JsonDocument& doc, const char*& reason,
                           PumpWiringMap* wiring = nullptr) {
  auto fail = [&](const char* message) {
    reason = message;
    return false;
  };
  if (doc.overflowed() || doc["version"] != 3 || !doc["revision"].is<uint32_t>() ||
      measureJson(doc) > MAX_CONFIG_BYTES) {
    return fail("Configuration invalide ou trop volumineuse.");
  }
  if (!doc["libraryRevision"].isUnbound() && !doc["libraryRevision"].is<uint32_t>()) {
    return fail("Révision de catalogue invalide.");
  }
  if (!doc["categories"].is<JsonArray>() || doc["categories"].size() > 32 ||
      !doc["liquids"].is<JsonObject>() || doc["liquids"].size() > 120 ||
      !doc["recipes"].is<JsonArray>() || doc["recipes"].size() > 100) {
    return fail("Catalogue invalide.");
  }
  for (JsonObjectConst category : doc["categories"].as<JsonArrayConst>()) {
    if (!text(category["id"], 64) || !validId(category["id"].as<const char*>()) ||
        !text(category["name"], 32)) {
      return fail("Catégorie invalide.");
    }
    size_t matches = 0;
    for (JsonObjectConst other : doc["categories"].as<JsonArrayConst>()) {
      if (other["id"] == category["id"] || foldedName(other["name"].as<const char*>()) ==
                                               foldedName(category["name"].as<const char*>())) {
        matches++;
      }
    }
    if (matches != 1) {
      return fail("Catégorie en double.");
    }
  }
  if (!doc["pumps"].is<JsonArray>() || doc["pumps"].size() > hw::PUMP_SLOTS) {
    return fail("Liste de pompes invalide.");
  }
  bool active[hw::PUMP_SLOTS + 1] = {};
  for (JsonObjectConst pump : doc["pumps"].as<JsonArrayConst>()) {
    if (!pump["returnToBottle"].isUnbound() && !pump["returnToBottle"].is<bool>()) {
      return fail("Option de retour bouteille invalide.");
    }
    if (!pump["number"].is<int>() || !number(pump["number"], 1, hw::PUMP_SLOTS) ||
        !pump["pwm"].is<int>() || !number(pump["pwm"], 80, 255) ||
        !number(pump["flowMlMin"], 10, 1000)) {
      return fail("Réglage de pompe invalide.");
    }
    int id = pump["number"].as<int>();
    if (active[id]) {
      return fail("Numéro de pompe en double.");
    }
    active[id] = true;
  }
  PumpWiringMap decoded;
  if (!decodePumpWiring(doc["pumps"].as<JsonArrayConst>(), decoded, reason)) {
    return false;
  }
  bool assigned[hw::PUMP_SLOTS + 1] = {};
  JsonObjectConst liquids = doc["liquids"].as<JsonObjectConst>();
  for (JsonPairConst pair : liquids) {
    JsonObjectConst item = pair.value().as<JsonObjectConst>();
    if (!validId(pair.key().c_str()) || !text(item["name"], 48) || !text(item["group"], 32)) {
      return fail("Ingrédient invalide.");
    }
    size_t matches = 0;
    for (JsonPairConst other : liquids) {
      if (foldedName(other.value()["name"].as<const char*>()) ==
          foldedName(item["name"].as<const char*>())) {
        matches++;
      }
    }
    if (matches != 1) {
      return fail("Nom d’ingrédient en double.");
    }
    if (item["pump"].isUnbound() || !item["inCupboard"].is<bool>()) {
      return fail("Affectation ou disponibilité invalide.");
    }
    if (!item["pump"].isNull()) {
      if (!item["pump"].is<int>() || item["pump"].as<int>() < 1 ||
          item["pump"].as<int>() > hw::PUMP_SLOTS) {
        return fail("Numéro de pompe invalide.");
      }
      int pump = item["pump"].as<int>();
      if (!active[pump]) {
        return fail("Cet ingrédient utilise une pompe supprimée.");
      }
      if (assigned[pump]) {
        return fail("Une pompe ne peut servir qu’un ingrédient.");
      }
      assigned[pump] = true;
    }
  }
  for (JsonObjectConst recipe : doc["recipes"].as<JsonArrayConst>()) {
    if (!text(recipe["id"], 64) || !validId(recipe["id"].as<const char*>()) ||
        !text(recipe["name"], 48) || !text(recipe["description"], 160, true) ||
        !text(recipe["tag"], 32, true) || !text(recipe["code"], 12)) {
      return fail("Recette invalide.");
    }
    for (const char* c = recipe["code"].as<const char*>(); *c; c++) {
      if (!std::isalnum(static_cast<unsigned char>(*c)) && *c != '+' && *c != '#' && *c != '.' &&
          *c != '-') {
        return fail("Code de recette invalide.");
      }
    }
    if (!validIllustration(recipe["illustration"].as<const char*>())) {
      return fail("Illustration inconnue.");
    }
    std::string color = recipe["color"].as<const char*>() ? recipe["color"].as<const char*>() : "";
    if (color != "orange" && color != "green" && color != "red" && color != "yellow") {
      return fail("Couleur invalide.");
    }
    size_t matches = 0;
    for (JsonObjectConst other : doc["recipes"].as<JsonArrayConst>()) {
      if (other["id"] == recipe["id"] || foldedName(other["name"].as<const char*>()) ==
                                             foldedName(recipe["name"].as<const char*>())) {
        matches++;
      }
    }
    if (matches != 1) {
      return fail("Recette en double.");
    }
    bool categoryExists = false;
    for (JsonObjectConst category : doc["categories"].as<JsonArrayConst>()) {
      if (category["id"] == recipe["family"]) {
        categoryExists = true;
      }
    }
    if (!categoryExists || !recipe["ingredients"].is<JsonArrayConst>() ||
        recipe["ingredients"].size() < 1 || recipe["ingredients"].size() > 16) {
      return fail("Catégorie ou composition invalide.");
    }
    float total = 0;
    for (JsonObjectConst dose : recipe["ingredients"].as<JsonArrayConst>()) {
      if (!text(dose["liquid"], 64) || liquids[dose["liquid"].as<const char*>()].isNull() ||
          !number(dose["grams"], limits::MIN_RECIPE_DOSE_G, 500)) {
        return fail("Ingrédient ou masse invalide.");
      }
      size_t count = 0;
      for (JsonObjectConst other : recipe["ingredients"].as<JsonArrayConst>()) {
        if (other["liquid"] == dose["liquid"]) {
          count++;
        }
      }
      if (count != 1) {
        return fail("Ingrédient en double dans une recette.");
      }
      total += dose["grams"].as<float>();
    }
    if (total > 500) {
      return fail("Une recette ne peut pas dépasser 500 g.");
    }
  }
  JsonObjectConst cal = doc["calibration"];
  if (!doc["massToleranceGrams"].isUnbound() &&
      !number(doc["massToleranceGrams"], limits::MIN_MASS_TOLERANCE_G,
              limits::MAX_MASS_TOLERANCE_G)) {
    return fail("Tolérance de masse invalide (0,05 à 2 g).");
  }
  if (!number(cal["zeroRaw"], -8388608, 8388607) ||
      !number(cal["countsPerGram"], -10000000, 10000000) ||
      fabs(cal["countsPerGram"].as<double>()) < .001 || !number(cal["referenceGrams"], 10, 2000) ||
      !validTimestamp(cal["calibratedAt"])) {
    return fail("Étalonnage invalide.");
  }
  if (wiring) {
    *wiring = decoded;
  }
  return true;
}
}  // namespace cocktail
