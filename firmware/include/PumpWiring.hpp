#pragma once

#include <ArduinoJson.h>

#include <array>

#include "HardwarePins.hpp"

namespace cocktail {
struct PumpWiring {
  int in1 = -1;
  int in2 = -1;
  int enable = -1;
  char channel = '\0';

  bool operator==(const PumpWiring& other) const {
    return in1 == other.in1 && in2 == other.in2 && enable == other.enable &&
           channel == other.channel;
  }
};

using PumpWiringMap = std::array<PumpWiring, hw::PUMP_SLOTS>;

inline bool motorOutputPin(JsonVariantConst value) {
  if (!value.is<int>()) {
    return false;
  }
  for (auto pin : hw::MOTOR_OUTPUT_PINS) {
    if (value.as<int>() == pin) {
      return true;
    }
  }
  return false;
}

// Appelé après la validation des numéros de pompe.
inline bool decodePumpWiring(JsonArrayConst pumps, PumpWiringMap& result, const char*& reason) {
  bool used[40] = {};
  result = {};
  for (JsonObjectConst pump : pumps) {
    const int index = pump["number"].as<int>() - 1;
    PumpWiring wiring{hw::PUMP_IN1[index], hw::PUMP_IN2[index]};
    if (!pump["wiring"].isUnbound()) {
      JsonVariantConst value = pump["wiring"];
      const bool l298n = value["driver"] == "l298n";
      if (!value.is<JsonObjectConst>() || (!l298n && value["driver"] != "drv8871") ||
          !motorOutputPin(value["in1"]) || !motorOutputPin(value["in2"]) ||
          (l298n && (!motorOutputPin(value["enable"]) ||
                     (value["channel"] != "A" && value["channel"] != "B"))) ||
          (!l298n && (!value["enable"].isUnbound() || !value["channel"].isUnbound()))) {
        reason = "Pilote, canal ou GPIO de pompe invalide.";
        return false;
      }
      wiring.in1 = value["in1"].as<int>();
      wiring.in2 = value["in2"].as<int>();
      if (l298n) {
        wiring.enable = value["enable"].as<int>();
        wiring.channel = value["channel"].as<const char*>()[0];
      }
    }
    for (int pin : {wiring.in1, wiring.in2, wiring.enable}) {
      if (pin < 0) {
        continue;
      }
      if (used[pin]) {
        reason = "Chaque GPIO ne peut être utilisé qu’une seule fois.";
        return false;
      }
      used[pin] = true;
    }
    result[index] = wiring;
  }
  return true;
}
}  // namespace cocktail
