#include <cassert>
#include <cmath>
#include <iostream>
#include <string>
using String = std::string;
#include "DefaultConfig.hpp"
#include "PersistentStore.hpp"
using namespace cocktail;
void seed(const char* key, JsonDocument& doc) {
  std::string json;
  serializeJson(doc, json);
  StorageHeader header{STORAGE_MAGIC, doc["revision"].as<uint32_t>(),
                       static_cast<uint32_t>(json.size()),
                       crc32(reinterpret_cast<const uint8_t*>(json.data()), json.size())};
  std::vector<uint8_t> bytes(sizeof header + json.size());
  memcpy(bytes.data(), &header, sizeof header);
  memcpy(bytes.data() + sizeof header, json.data(), json.size());
  fakeNvs::values[std::string("cocktails-v2/") + key] = bytes;
}
int main() {
  JsonDocument legacy;
  assert(!deserializeJson(legacy, DEFAULT_CONFIG));
  legacy.remove("libraryRevision");
  legacy.remove("massToleranceGrams");
  legacy["recipes"].as<JsonArray>().remove(4);
  legacy["liquids"].remove("menthe-concentree");
  legacy["liquids"].remove("coca-cola");
  legacy["version"] = 2;
  legacy["revision"] = 7;
  legacy["calibration"]["referenceGrams"] = 500;
  for (JsonObject pump : legacy["pumps"].as<JsonArray>()) {
    pump.remove("number");
    pump.remove("returnToBottle");
    pump.remove("wiring");
  }
  for (JsonPair ingredient : legacy["liquids"].as<JsonObject>()) {
    ingredient.value().as<JsonObject>().remove("inCupboard");
  }
  for (JsonObject recipe : legacy["recipes"].as<JsonArray>()) {
    recipe.remove("illustration");
  }
  seed("config-a", legacy);
  legacy["revision"] = 8;
  seed("config-b", legacy);
  fakeNvs::values["cocktails-v2/config-b"].back() ^= 1;
  PersistentStore store;
  assert(store.begin());
  JsonDocument loaded;
  assert(store.load(loaded));
  assert(store.needsMigration());
  assert(loaded["revision"] == 7 && loaded["version"] == 3);
  assert(loaded["massToleranceGrams"] == limits::DEFAULT_MASS_TOLERANCE_G);
  assert(loaded["calibration"]["referenceGrams"] == 500);
  assert(loaded["pumps"][2]["number"] == 3);
  assert(loaded["pumps"][2]["wiring"]["driver"] == "l298n");
  assert(loaded["pumps"][2]["wiring"]["channel"] == "A");
  assert(loaded["pumps"][2]["wiring"]["in1"] == 18);
  assert(loaded["pumps"][2]["wiring"]["in2"] == 19);
  assert(loaded["pumps"][2]["wiring"]["enable"] == 21);
  assert(loaded["pumps"][3]["wiring"]["driver"] == "l298n");
  assert(loaded["pumps"][3]["wiring"]["channel"] == "B");
  assert(loaded["pumps"][3]["wiring"]["in1"] == 23);
  assert(loaded["pumps"][3]["wiring"]["in2"] == 13);
  assert(loaded["pumps"][3]["wiring"]["enable"] == 22);
  assert(loaded["pumps"][0]["returnToBottle"] == true);
  loaded["pumps"][0]["returnToBottle"] = false;
  assert(loaded["libraryRevision"] == 3);
  assert(loaded["recipes"][4]["id"] == "python-colada");
  assert(loaded["recipes"][4]["illustration"] == "cola-mint");
  loaded["revision"] = 8;
  assert(store.save(loaded));
  assert(!store.needsMigration());
  PersistentStore reboot;
  assert(reboot.begin());
  JsonDocument afterReboot;
  assert(reboot.load(afterReboot));
  assert(!reboot.needsMigration());
  assert(afterReboot["revision"] == 8);
  assert(afterReboot["pumps"][0]["returnToBottle"] == false);
  assert(afterReboot["pumps"][3]["wiring"]["enable"] == 22);
  assert(afterReboot["recipes"][4]["id"] == "python-colada");
  assert(afterReboot["liquids"].size() == 72);
  loaded["liquids"]["ananas"]["inCupboard"] = true;
  loaded["recipes"][0]["illustration"] = "tiki";
  loaded["massToleranceGrams"] = 0.65;
  loaded["revision"] = 9;
  assert(store.save(loaded));
  PersistentStore secondReboot;
  secondReboot.begin();
  assert(secondReboot.load(afterReboot));
  assert(afterReboot["liquids"]["ananas"]["inCupboard"] == true);
  assert(afterReboot["recipes"][0]["illustration"] == "tiki");
  assert(std::fabs(afterReboot["massToleranceGrams"].as<double>() - 0.65) < 1e-6);
  fakeNvs::failWrite = true;
  loaded["revision"] = 10;
  assert(!store.save(loaded));
  fakeNvs::failWrite = false;
  fakeNvs::tornWrite = true;
  assert(!store.save(loaded));
  fakeNvs::tornWrite = false;
  PersistentStore thirdReboot;
  thirdReboot.begin();
  assert(thirdReboot.load(afterReboot));
  assert(afterReboot["revision"] == 9);
  fakeNvs::values["cocktails-v2/config-a"].back() ^= 1;
  const auto damagedSlots = fakeNvs::values;
  PersistentStore damaged;
  damaged.begin();
  JsonDocument unavailable;
  assert(!damaged.load(unavailable));
  assert(damaged.hasStoredData());
  assert(fakeNvs::values == damagedSlots);

  JsonDocument oldAssignments;
  assert(!deserializeJson(oldAssignments, DEFAULT_CONFIG));
  oldAssignments["revision"] = 20;
  oldAssignments["libraryRevision"] = 2;
  oldAssignments["calibration"]["referenceGrams"] = 500;
  oldAssignments["pumps"][2]["wiring"]["enable"] = 4;
  oldAssignments["pumps"][2]["pwm"] = 170;
  oldAssignments["liquids"]["pomme"]["pump"] = nullptr;
  oldAssignments["liquids"]["menthe"]["pump"] = nullptr;
  oldAssignments["liquids"]["coca-cola"]["pump"] = nullptr;
  oldAssignments["liquids"]["orange"]["pump"] = 1;
  oldAssignments["liquids"]["grenadine"]["pump"] = 2;
  oldAssignments["liquids"]["tonic"]["pump"] = 3;
  oldAssignments["liquids"]["citron"]["pump"] = 4;
  fakeNvs::values.clear();
  seed("config-a", oldAssignments);
  PersistentStore assignmentStore;
  assert(assignmentStore.begin() && assignmentStore.load(loaded));
  assert(assignmentStore.needsMigration());
  assert(loaded["libraryRevision"] == 3);
  assert(loaded["liquids"]["pomme"]["pump"] == 1);
  assert(loaded["liquids"]["orange"]["pump"] == 2);
  assert(loaded["liquids"]["menthe"]["pump"] == 3);
  assert(loaded["liquids"]["coca-cola"]["pump"] == 4);
  assert(loaded["liquids"]["grenadine"]["pump"].isNull());
  assert(loaded["liquids"]["tonic"]["pump"].isNull());
  assert(loaded["liquids"]["citron"]["pump"].isNull());
  assert(loaded["calibration"] == oldAssignments["calibration"]);
  assert(loaded["pumps"] == oldAssignments["pumps"]);
  assert(loaded["recipes"] == oldAssignments["recipes"]);
  loaded["revision"] = 21;
  assert(assignmentStore.save(loaded));
  PersistentStore assignmentReboot;
  assert(assignmentReboot.begin() && assignmentReboot.load(afterReboot));
  assert(!assignmentReboot.needsMigration());
  assert(afterReboot["liquids"] == loaded["liquids"]);

  auto customAssignments = oldAssignments;
  customAssignments["liquids"]["citron"]["pump"] = nullptr;
  customAssignments["liquids"]["menthe"]["pump"] = 4;
  assert(upgradeConfig(customAssignments));
  assert(customAssignments["liquids"]["orange"]["pump"] == 1);
  assert(customAssignments["liquids"]["grenadine"]["pump"] == 2);
  assert(customAssignments["liquids"]["menthe"]["pump"] == 4);
  assert(!upgradeConfig(customAssignments));
  std::cout << "PASS: vrai PersistentStore avec NVS simulée, migration v2/v3, retour au slot "
               "valide, redémarrage et échecs d’écriture.\n";
}
