#include <cassert>
#include <iostream>

#include "ConfigValidation.hpp"
#include "DefaultConfig.hpp"
#include "RecipePlanning.hpp"
using namespace cocktail;
JsonDocument defaults() {
  JsonDocument value;
  assert(!deserializeJson(value, DEFAULT_CONFIG));
  return value;
}
int main() {
  const char* reason = nullptr;
  auto value = defaults();
  assert(validateConfig(value, reason));
  auto wiringConfig = defaults();
  PumpWiringMap wiring;
  assert(validateConfig(wiringConfig, reason, &wiring));
  assert(wiring[0].in1 == hw::PUMP_IN1[0] && wiring[0].enable == -1);
  assert(wiring[2].in1 == 18 && wiring[2].in2 == 19 && wiring[2].enable == 21 &&
         wiring[2].channel == 'A');
  assert(wiring[3].in1 == 23 && wiring[3].in2 == 13 && wiring[3].enable == 22 &&
         wiring[3].channel == 'B');
  auto custom = wiringConfig["pumps"][0]["wiring"].to<JsonObject>();
  custom["driver"] = "l298n";
  custom["channel"] = "B";
  custom["in1"] = 25;
  custom["in2"] = 26;
  custom["enable"] = 16;
  assert(validateConfig(wiringConfig, reason, &wiring));
  assert(wiring[0].channel == 'B' && wiring[0].enable == 16);
  custom["enable"] = 27;
  assert(!validateConfig(wiringConfig, reason));
  custom["enable"] = hw::SCALE_CLOCK;
  assert(!validateConfig(wiringConfig, reason));
  custom.remove("enable");
  assert(!validateConfig(wiringConfig, reason));
  auto legacyWiring = defaults();
  auto legacyPumps = legacyWiring["pumps"].as<JsonArray>();
  legacyPumps[2]["wiring"]["enable"] = 16;
  legacyPumps[3].remove("wiring");
  auto legacyFifth = legacyPumps.add<JsonObject>();
  legacyFifth["number"] = 5;
  legacyFifth["pwm"] = 200;
  legacyFifth["flowMlMin"] = 200;
  legacyFifth["returnToBottle"] = true;
  assert(upgradeConfig(legacyWiring));
  assert(validateConfig(legacyWiring, reason, &wiring));
  assert(wiring[2].enable == 16 && wiring[3].enable == -1 && wiring[4].in1 == 21);
  assert(legacyWiring["pumps"][3]["wiring"]["driver"] == "drv8871");
  legacyWiring["pumps"].as<JsonArray>().remove(4);
  assert(!upgradeConfig(legacyWiring));
  assert(value["liquids"].size() == 72);
  assert(value["recipes"].size() == 43);
  const char* recipeIds[]{"jus-fusion", "pomme-script", "orange-cola", "cola-mint", "cola-merge"};
  const int pumps[][4]{{1, 2}, {1, 3}, {2, 4}, {3, 4}, {1, 2, 3, 4}};
  const int grams[][4]{{100, 80}, {160, 6}, {65, 115}, {5, 170}, {45, 65, 6, 90}};
  for (size_t i = 0; i < 5; ++i) {
    auto recipe = value["recipes"][37 + i];
    assert(recipe["id"] == recipeIds[i]);
    const auto plan = buildRecipePlan(value.as<JsonObjectConst>(), recipe);
    assert(plan.valid() && plan.count == (i == 4 ? 4 : 2));
    for (size_t dose = 0; dose < plan.count; ++dose) {
      assert(plan.ingredients[dose].pump == pumps[i][dose]);
      assert(plan.ingredients[dose].grams == grams[i][dose]);
    }
  }
  assert(value["recipes"][42]["id"] == "carlos");
  const auto carlos = buildRecipePlan(value.as<JsonObjectConst>(), value["recipes"][42]);
  assert(carlos.valid() && carlos.count == 3);
  assert(carlos.ingredients[0].pump == 1 && carlos.ingredients[0].grams == 105);
  assert(carlos.ingredients[1].pump == 2 && carlos.ingredients[1].grams == 65);
  assert(carlos.ingredients[2].pump == 3 && carlos.ingredients[2].grams == 5);
  auto beforeCarlos = defaults();
  beforeCarlos["libraryRevision"] = 3;
  beforeCarlos["recipes"].as<JsonArray>().remove(42);
  assert(upgradeConfig(beforeCarlos) && validateConfig(beforeCarlos, reason));
  assert(beforeCarlos["recipes"][42]["id"] == "carlos");
  auto previous = defaults();
  previous["libraryRevision"] = 1;
  previous["liquids"]["pomme"]["pump"] = nullptr;
  previous["liquids"]["grenadine"]["pump"] = 1;
  for (int i = 0; i < 5; ++i) {
    previous["recipes"].as<JsonArray>().remove(37);
  }
  assert(upgradeConfig(previous) && validateConfig(previous, reason));
  assert(previous["recipes"].size() == 43);
  assert(previous["liquids"]["grenadine"]["pump"] == 1);
  assert(previous["liquids"]["pomme"]["pump"].isNull());
  assert(!upgradeConfig(previous));
  // Le plan de commande fige les doses ; une nouvelle affectation exige un nouveau plan.
  assert(value["pumps"][0]["returnToBottle"] == true);
  value["pumps"][1]["pwm"] = 180;
  const auto plan = buildRecipePlan(value.as<JsonObjectConst>(), value["recipes"][39]);
  assert(plan.valid() && plan.ingredients[0].pump == 2);
  assert(plan.ingredients[0].returnToBottle && plan.ingredients[0].pwm == 180);
  value["liquids"]["orange"]["pump"] = nullptr;
  assert(!buildRecipePlan(value.as<JsonObjectConst>(), value["recipes"][39]).valid());
  assert(plan.valid() && plan.ingredients[0].pump == 2);
  value = defaults();
  value["pumps"][0].remove("returnToBottle");
  value["pumps"][1]["returnToBottle"] = false;
  assert(buildRecipePlan(value.as<JsonObjectConst>(), value["recipes"][37])
             .ingredients[0]
             .returnToBottle);
  assert(upgradeConfig(value));
  assert(value["pumps"][0]["returnToBottle"] == true);
  assert(value["pumps"][1]["returnToBottle"] == false);
  assert(!upgradeConfig(value));
  value["pumps"][0]["returnToBottle"] = "oui";
  assert(!validateConfig(value, reason));
  value["pumps"][0]["returnToBottle"] = true;
  assert(validateConfig(value, reason));
  // An existing v3 station gains the new drink without losing its settings.
  value.remove("libraryRevision");
  value["recipes"].as<JsonArray>().remove(4);
  value["liquids"].remove("menthe-concentree");
  value["liquids"].remove("coca-cola");
  value["pumps"][0]["pwm"] = 180;
  value["recipes"][0]["ingredients"][0]["grams"] = 91;
  value["calibration"]["referenceGrams"] = 500;
  assert(upgradeConfig(value));
  assert(value["libraryRevision"] == 4);
  assert(value["liquids"].size() == 72 && value["recipes"].size() == 43);
  assert(value["recipes"][4]["id"] == "python-colada");
  assert(value["recipes"][4]["family"] == "fizz");
  assert(value["recipes"][4]["illustration"] == "cola-mint");
  assert(value["recipes"][4]["ingredients"][0]["grams"] == 10);
  assert(value["recipes"][4]["ingredients"][1]["grams"] == 170);
  assert(value["pumps"][0]["pwm"] == 180);
  assert(value["recipes"][0]["ingredients"][0]["grams"] == 91);
  assert(value["calibration"]["referenceGrams"] == 500);
  assert(validateConfig(value, reason));
  assert(!upgradeConfig(value));
  value["recipes"].as<JsonArray>().remove(4);
  assert(!upgradeConfig(value));  // A deliberate deletion stays deleted.
  assert(value["recipes"].size() == 42);
  value = defaults();
  value["liquids"]["citron"]["pump"] = 1;
  assert(!validateConfig(value, reason));
  value = defaults();
  value["recipes"][37]["ingredients"][0]["grams"] = 0.1;
  assert(validateConfig(value, reason));
  assert(buildRecipePlan(value.as<JsonObjectConst>(), value["recipes"][37]).valid());
  value["recipes"][37]["ingredients"][0]["grams"] = 0.09;
  assert(!validateConfig(value, reason));
  value = defaults();
  value["recipes"][0]["ingredients"][0]["grams"] = -1;
  assert(!validateConfig(value, reason));
  value = defaults();
  value["recipes"][0]["family"] = "inconnue";
  assert(!validateConfig(value, reason));
  value = defaults();
  value["calibration"]["countsPerGram"] = 0;
  assert(!validateConfig(value, reason));
  value = defaults();
  value["calibration"]["countsPerGram"] = -420;
  value["calibration"]["referenceGrams"] = 500;
  assert(validateConfig(value, reason));
  value = defaults();
  value["recipes"][0]["name"] = "";
  assert(!validateConfig(value, reason));
  value = defaults();
  value["liquids"]["orange"]["name"] = std::string(49, 'a');
  assert(!validateConfig(value, reason));
  value = defaults();
  value["liquids"]["orange"].remove("pump");
  assert(!validateConfig(value, reason));
  value = defaults();
  value["pumps"][0]["pwm"] = 300;
  assert(!validateConfig(value, reason));
  value = defaults();
  value["liquids"]["citron"]["name"] = "JUS D’ORANGE";
  assert(!validateConfig(value, reason));
  value = defaults();
  value["calibration"]["calibratedAt"] = "2026-02-31T12:00:00.000Z";
  assert(!validateConfig(value, reason));
  value = defaults();
  value["calibration"]["calibratedAt"] = "2026-12-04T00:00:00.000Z";
  assert(validateConfig(value, reason));
  value = defaults();
  value["liquids"]["orange"]["inCupboard"] = "oui";
  assert(!validateConfig(value, reason));
  value = defaults();
  value["recipes"][0]["illustration"] = "inconnue";
  assert(!validateConfig(value, reason));
  value = defaults();
  value["pumps"].as<JsonArray>().remove(1);
  value["liquids"]["orange"]["pump"] = nullptr;
  assert(validateConfig(value, reason));
  assert(pumpSettings(value["pumps"], 2).isNull());
  assert(pumpSettings(value["pumps"], 3)["number"] == 3);
  JsonObject extra = value["pumps"].add<JsonObject>();
  extra["number"] = 5;
  extra["pwm"] = 200;
  extra["flowMlMin"] = 200;
  extra["returnToBottle"] = false;
  auto extraWiring = extra["wiring"].to<JsonObject>();
  extraWiring["driver"] = "drv8871";
  extraWiring["in1"] = 16;
  extraWiring["in2"] = 4;
  value["liquids"]["grenadine"]["pump"] = 5;
  value["liquids"]["grenadine"]["inCupboard"] = true;
  assert(validateConfig(value, reason));
  extra["number"] = 7;
  assert(!validateConfig(value, reason));
  value = defaults();
  value["version"] = 2;
  for (JsonObject pump : value["pumps"].as<JsonArray>()) {
    pump.remove("number");
  }
  for (JsonPair ingredient : value["liquids"].as<JsonObject>()) {
    ingredient.value().as<JsonObject>().remove("inCupboard");
  }
  for (JsonObject recipe : value["recipes"].as<JsonArray>()) {
    recipe.remove("illustration");
  }
  assert(upgradeConfig(value));
  assert(value["version"] == 3);
  assert(value["pumps"][2]["number"] == 3);
  assert(value["recipes"][0]["illustration"] == "highball");
  assert(value["liquids"]["orange"]["inCupboard"] == false);
  assert(validateConfig(value, reason));
  std::cout << "PASS: schéma JSON réel ArduinoJson 7.4.2, catalogue, masses, catégories, pompes et "
               "étalonnage.\n";
}
