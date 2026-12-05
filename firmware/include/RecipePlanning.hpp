#pragma once

#include "ConfigValidation.hpp"
#include "StationControl.hpp"

namespace cocktail {
/** Prépare les doses hors de la tâche moteur. Une affectation absente produit un plan invalide. */
inline RecipePlan buildRecipePlan(JsonObjectConst configuration, JsonObjectConst recipe) {
  RecipePlan plan;
  for (JsonObjectConst item : recipe["ingredients"].as<JsonArrayConst>()) {
    if (plan.count == plan.ingredients.size()) {
      return {};
    }
    const char* liquid = item["liquid"];
    if (!liquid) {
      return {};
    }
    const int number = configuration["liquids"][liquid]["pump"];
    const JsonObjectConst pump = pumpSettings(configuration["pumps"], number);
    if (pump.isNull()) {
      return {};
    }
    plan.ingredients[plan.count++] = {number, item["grams"].as<float>(), pump["pwm"].as<uint8_t>(),
                                      pump["flowMlMin"].as<float>(),
                                      pump["returnToBottle"] == true};
  }
  return plan;
}
}  // namespace cocktail
