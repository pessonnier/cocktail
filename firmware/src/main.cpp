#include <Arduino.h>
#include <ArduinoJson.h>
#include <LittleFS.h>
#include <WebServer.h>
#include <WiFi.h>

#include <algorithm>
#include <cmath>
#include <deque>

#include "DefaultConfig.hpp"
#include "HardwarePins.hpp"
#include "Hx711Reader.hpp"
#include "PersistentStore.hpp"
#include "RecipePlanning.hpp"
#include "ReleaseVersion.hpp"
#include "StationControl.hpp"

using namespace cocktail;

namespace {
constexpr size_t SAMPLE_WINDOW = 16;
constexpr size_t MIN_READY_SAMPLES = 12;
constexpr size_t MAX_ORDERS = 12;
constexpr long STABLE_RAW_RANGE = 2000;
constexpr long SATURATION_RAW = 8388500;

static_assert(hw::PUMP_SLOTS * 2 <= 16,
              "Deux canaux LEDC sont requis par pompe sur ESP32-WROOM-32.");
WebServer server(80);
Hx711Reader scale;
PersistentStore store;
JsonDocument configuration;
SemaphoreHandle_t stateMutex;
struct StateLock {
  StateLock(const StateLock&) = delete;
  StateLock& operator=(const StateLock&) = delete;
  bool held = true;
  StateLock() {
    xSemaphoreTake(stateMutex, portMAX_DELAY);
  }
  void release() {
    if (held) {
      xSemaphoreGive(stateMutex);
      held = false;
    }
  }
  ~StateLock() {
    release();
  }
};
struct Order {
  uint32_t id;
  String recipeId, name, clientId;
  JsonDocument recipe;
  RecipePlan plan;  // Préparé à la commande et réactualisé après une nouvelle affectation.
  bool manual = false;
  std::array<float, hw::PUMP_SLOTS> measured{};
};
std::deque<Order> queue;
struct DoseWarning {
  uint32_t id, orderId;
  StationControl::TickResult::CompletedDose dose;
};
std::deque<DoseWarning> doseWarnings;
uint32_t nextDoseWarningId = 1;
uint32_t lastInterruptedOrderId = 0;
float lastInterruptedMass = 0;
std::array<float, hw::PUMP_SLOTS> manualMasses{};
std::array<String, hw::PUMP_SLOTS> manualLiquids{};
float lastManualDoseMass = 0;
uint32_t manualRecipeOrderId = 0;
uint32_t nextOrderId = 1;
bool zeroCaptured = false, calibrationComplete = false, storageReady = false;
bool scaleSaturated = false;
float grossMass = 0;
long latestRaw = 0, samples[SAMPLE_WINDOW] = {};
size_t sampleCount = 0, sampleCursor = 0;
uint32_t lastSampleAt = 0;
double calibrationZero = 0, calibrationReference = 200, calibrationZeroRange = 0;
double calibrationFactor = 0;
String calibrationTimestamp;
StationControl station;
PumpOutputs appliedOutputs{};
PumpWiringMap pumpWiring{};

enum class CalibrationSignal { Collecting, Missing, Saturated, Unstable, Stable };
CalibrationSignal pendingSignal = CalibrationSignal::Collecting;
CalibrationSignal reportedSignal = CalibrationSignal::Collecting;
uint32_t calibrationSignalSince = 0;
struct CalibrationEvent {
  uint32_t id;
  const char* message;
  bool incident;
};
std::deque<CalibrationEvent> calibrationEvents;
uint32_t nextCalibrationEventId = 1;

void logCalibration(const char* message, bool incident = false) {
  if (calibrationEvents.size() == 16) {
    calibrationEvents.pop_front();
  }
  calibrationEvents.push_back({nextCalibrationEventId++, message, incident});
}

bool calibrated() {
  return !configuration["calibration"]["calibratedAt"].isNull();
}
bool sensorReady(uint32_t now = millis()) {
  return sampleCount >= MIN_READY_SAMPLES && now - lastSampleAt <= limits::SENSOR_TIMEOUT_MS;
}
double averageRaw() {
  if (!sampleCount) {
    return latestRaw;
  }
  double total = 0;
  for (size_t i = 0; i < sampleCount; i++) {
    total += samples[i];
  }
  return total / sampleCount;
}
double rawRange() {
  if (!sampleCount) {
    return 1e9;
  }
  auto extremes = std::minmax_element(samples, samples + sampleCount);
  return static_cast<double>(*extremes.second) - *extremes.first;
}
double rawToGrams(double raw) {
  return (raw - configuration["calibration"]["zeroRaw"].as<double>()) /
         configuration["calibration"]["countsPerGram"].as<double>();
}
double massTolerance() {
  return configuration["massToleranceGrams"] |
         static_cast<double>(limits::DEFAULT_MASS_TOLERANCE_G);
}
bool stableWeight(uint32_t now = millis()) {
  return sensorReady(now) &&
         rawRange() / std::fabs(configuration["calibration"]["countsPerGram"].as<double>()) <
             massTolerance();
}
CalibrationSignal calibrationSignal(uint32_t now = millis()) {
  if (scaleSaturated) {
    return CalibrationSignal::Saturated;
  }
  if (now - lastSampleAt > limits::SENSOR_TIMEOUT_MS) {
    return CalibrationSignal::Missing;
  }
  if (!sensorReady(now)) {
    return CalibrationSignal::Collecting;
  }
  // Le nouveau coefficient donne la première estimation fiable en grammes.
  const bool stable = calibrationComplete
                          ? rawRange() / std::fabs(calibrationFactor) < massTolerance()
                          : rawRange() < STABLE_RAW_RANGE;
  return stable ? CalibrationSignal::Stable : CalibrationSignal::Unstable;
}
const char* calibrationSignalMessage(CalibrationSignal signal) {
  switch (signal) {
    case CalibrationSignal::Collecting:
      return "Acquisition de nouvelles mesures de la balance.";
    case CalibrationSignal::Missing:
      return "Aucune mesure récente du HX711. Vérifiez son branchement.";
    case CalibrationSignal::Saturated:
      return "Le HX711 est saturé. Vérifiez la charge et le câblage.";
    case CalibrationSignal::Unstable:
      return "Mesures instables. Évitez les vibrations et attendez la stabilisation du plateau.";
    case CalibrationSignal::Stable:
      return "Mesure de balance stable.";
  }
  return "Mesure de balance indisponible.";
}
bool stableRaw() {
  return calibrationSignal() == CalibrationSignal::Stable;
}
bool referenceDetected() {
  const double minimumDelta = std::max(10.0, 4 * std::max(calibrationZeroRange, rawRange()));
  return std::fabs(averageRaw() - calibrationZero) > minimumDelta;
}
bool calibrationPlateEmpty(bool useCapturedReference) {
  if (!stableRaw()) {
    return false;
  }
  if (useCapturedReference) {
    return std::fabs((averageRaw() - calibrationZero) / calibrationFactor) + massTolerance() <
           limits::EMPTY_PLATE_G;
  }
  return !calibrated() || (stableWeight() && std::fabs(rawToGrams(averageRaw())) + massTolerance() <
                                                 limits::EMPTY_PLATE_G);
}
void clearScaleSamples() {
  sampleCount = sampleCursor = 0;
}
void prepareCalibrationCapture() {
  clearScaleSamples();
  pendingSignal = reportedSignal = CalibrationSignal::Collecting;
  calibrationSignalSince = millis();
}
void trackCalibrationSignal(uint32_t now) {
  if (!station.calibrating() || station.phase() == ServicePhase::Fault) {
    return;
  }
  const auto signal = calibrationSignal(now);
  if (signal != pendingSignal) {
    pendingSignal = signal;
    calibrationSignalSince = now;
  }
  if (signal == reportedSignal || signal == CalibrationSignal::Collecting ||
      (signal == CalibrationSignal::Unstable && now - calibrationSignalSince < 2000)) {
    return;
  }
  if (signal != CalibrationSignal::Stable || reportedSignal != CalibrationSignal::Collecting) {
    logCalibration(calibrationSignalMessage(signal), signal != CalibrationSignal::Stable);
  }
  reportedSignal = signal;
}
bool emergencyActive() {
  return digitalRead(hw::EMERGENCY_PIN) != LOW;
}
void allOff() {
  appliedOutputs = {};
  for (int channel = 0; channel < hw::PUMP_SLOTS * 2; channel++) {
    ledcWrite(channel, 0);
  }
  for (const auto& wiring : pumpWiring) {
    if (wiring.enable >= 0) {
      digitalWrite(wiring.in1, LOW);
      digitalWrite(wiring.in2, LOW);
    }
  }
}
void configurePumpPins(const PumpWiringMap& next) {
  allOff();
  for (const auto& wiring : pumpWiring) {
    if (wiring.enable >= 0) {
      ledcDetachPin(wiring.enable);
    } else if (wiring.in1 >= 0) {
      ledcDetachPin(wiring.in1);
      ledcDetachPin(wiring.in2);
    }
    for (int pin : {wiring.in1, wiring.in2, wiring.enable}) {
      if (pin >= 0) {
        pinMode(pin, INPUT_PULLDOWN);
      }
    }
  }
  for (size_t i = 0; i < next.size(); ++i) {
    const auto& wiring = next[i];
    if (wiring.in1 < 0) {
      continue;
    }
    for (int pin : {wiring.in1, wiring.in2, wiring.enable}) {
      if (pin >= 0) {
        digitalWrite(pin, LOW);
        pinMode(pin, OUTPUT);
      }
    }
    if (wiring.enable >= 0) {
      ledcAttachPin(wiring.enable, i * 2);
    } else {
      ledcAttachPin(wiring.in1, i * 2);
      ledcAttachPin(wiring.in2, i * 2 + 1);
    }
  }
  pumpWiring = next;
}
// L'horloge et la mesure sont capturées une seule fois par décision de service.
ScaleObservation observation() {
  const uint32_t now = millis();
  return {now,
          now - lastSampleAt,
          grossMass,
          static_cast<float>(rawToGrams(averageRaw())),
          sensorReady(now),
          stableWeight(now),
          calibrated(),
          emergencyActive(),
          static_cast<float>(massTolerance())};
}
void applyPumpOutputs(const PumpOutputs& outputs) {
  // Couper les sorties opposées et désactiver ENA/ENB avant de changer de sens.
  for (int i = 0; i < hw::PUMP_SLOTS; ++i) {
    const auto& wiring = pumpWiring[i];
    if (wiring.in1 < 0) {
      continue;
    }
    if (wiring.enable >= 0) {
      if ((outputs[i].in1 != 0) != (appliedOutputs[i].in1 != 0) ||
          (outputs[i].in2 != 0) != (appliedOutputs[i].in2 != 0)) {
        ledcWrite(i * 2, 0);
      }
      continue;
    }
    if (!outputs[i].in1) {
      ledcWrite(i * 2, 0);
    }
    if (!outputs[i].in2) {
      ledcWrite(i * 2 + 1, 0);
    }
  }
  for (int i = 0; i < hw::PUMP_SLOTS; ++i) {
    const auto& wiring = pumpWiring[i];
    if (wiring.in1 < 0) {
      continue;
    }
    if (wiring.enable >= 0) {
      digitalWrite(wiring.in1, outputs[i].in1 ? HIGH : LOW);
      digitalWrite(wiring.in2, outputs[i].in2 ? HIGH : LOW);
      ledcWrite(i * 2, std::max(outputs[i].in1, outputs[i].in2));
      continue;
    }
    if (outputs[i].in1) {
      ledcWrite(i * 2, outputs[i].in1);
    }
    if (outputs[i].in2) {
      ledcWrite(i * 2 + 1, outputs[i].in2);
    }
  }
  appliedOutputs = outputs;
}

void failStation(const char* message) {
  allOff();
  station.fail(message);
}
void pollScale() {
  long raw;
  if (!scale.poll(raw)) {
    return;
  }
  // Les extrêmes 24 bits indiquent un pont débranché ou saturé.
  if (raw <= -SATURATION_RAW || raw >= SATURATION_RAW) {
    scaleSaturated = true;
    clearScaleSamples();
    if (!station.calibrating()) {
      failStation("Capteur débranché ou saturé.");
    }
    return;
  }
  const uint32_t now = millis();
  if (now - lastSampleAt > limits::SENSOR_TIMEOUT_MS) {
    clearScaleSamples();
  }
  scaleSaturated = false;
  latestRaw = raw;
  samples[sampleCursor] = latestRaw;
  sampleCursor = (sampleCursor + 1) % SAMPLE_WINDOW;
  sampleCount = std::min<size_t>(sampleCount + 1, SAMPLE_WINDOW);
  lastSampleAt = now;
  grossMass = rawToGrams(latestRaw);
}

/** La tâche moteur n'attend jamais un client HTTP. Le mutex protège une transition complète. */
void controlTask(void*) {
  for (;;) {
    {
      StateLock guard;
      pollScale();
      trackCalibrationSignal(millis());
      const auto previousPhase = station.phase();
      const auto result =
          station.update(observation(), queue.empty() ? nullptr : &queue.front().plan);
      applyPumpOutputs(result.outputs);
      if (!queue.empty() && !queue.front().manual && station.phase() == ServicePhase::Filling &&
          (previousPhase == ServicePhase::Waiting || previousPhase == ServicePhase::Stabilizing)) {
        queue.front().measured = {};
      }
      if (result.dose && !queue.empty()) {
        const auto& dose = *result.dose;
        if (queue.front().manual) {
          manualMasses[dose.pump - 1] += dose.measured;
          lastManualDoseMass = dose.measured;
          manualRecipeOrderId = queue.front().id;
        } else {
          queue.front().measured[dose.pump - 1] += dose.measured;
        }
        if (dose.measured > dose.target + massTolerance()) {
          if (doseWarnings.size() == 16) {
            doseWarnings.pop_front();
          }
          doseWarnings.push_back({nextDoseWarningId++, queue.front().id, dose});
        }
      }
      if (result.interruptedMass) {
        lastInterruptedOrderId = queue.front().id;
        lastInterruptedMass = *result.interruptedMass;
        queue.pop_front();
      } else if (result.collected) {
        queue.pop_front();
      }
    }
    vTaskDelay(pdMS_TO_TICKS(limits::CONTROL_PERIOD_MS));
  }
}

void appendOrder(JsonObject object, const Order& order) {
  object["id"] = order.id;
  object["recipeId"] = order.recipeId;
  object["name"] = order.name;
  object["clientId"] = order.clientId;
  object["manual"] = order.manual;
  object["recipe"].set(order.recipe.as<JsonObjectConst>());
}
double measuredRecipeGrams(double grams) {
  return std::round(grams * 10) / 10;
}
bool canStoreManualRecipe() {
  return storageReady && manualRecipeOrderId && !emergencyActive() &&
         station.canStoreManualRecipe() &&
         std::any_of(manualMasses.begin(), manualMasses.end(), [](float grams) {
           return measuredRecipeGrams(grams) >= limits::MIN_RECIPE_DOSE_G;
         });
}
void appendState(JsonObject object) {
  object["phase"] = phaseName(station.phase());
  if (lastInterruptedOrderId) {
    JsonObject interruption = object["lastInterruption"].to<JsonObject>();
    interruption["orderId"] = lastInterruptedOrderId;
    interruption["mass"] = lastInterruptedMass;
  } else {
    object["lastInterruption"] = nullptr;
  }
  const auto scale = observation();
  const bool manual = !queue.empty() && queue.front().manual;
  const auto phase = station.phase();
  object["motorTestAvailable"] = queue.empty() && station.canTestMotor(scale);
  if (const auto* test = station.motorTest()) {
    JsonObject active = object["motorTest"].to<JsonObject>();
    active["pump"] = test->pump;
    active["direction"] = test->reverse ? "reverse" : "forward";
    active["pwm"] = test->pwm;
    active["remainingMs"] = test->remainingMs(scale.now);
  } else {
    object["motorTest"] = nullptr;
  }
  object["returningAfterCancellation"] = phase == ServicePhase::Returning;
  object["canResume"] = !queue.empty() && storageReady && station.canResume(scale);
  object["manualTakeoverAvailable"] =
      !queue.empty() && !manual && storageReady && station.canTakeOver(scale);
  object["manualAvailable"] = storageReady && scale.calibrated && scale.usable() && scale.stable &&
                              !scale.emergency && station.tareCaptured() &&
                              ((queue.empty() && phase == ServicePhase::Waiting) ||
                               (manual && phase == ServicePhase::Ready));
  object["manualRecipeOrderId"] = manualRecipeOrderId;
  object["manualRecipeAvailable"] = canStoreManualRecipe();
  JsonArray masses = object["manualMasses"].to<JsonArray>();
  for (size_t i = 0; i < manualMasses.size(); ++i) {
    if (manualLiquids[i].length()) {
      JsonObject amount = masses.add<JsonObject>();
      amount["liquid"] = manualLiquids[i];
      amount["grams"] = manualMasses[i];
    }
  }
  if (manual &&
      (phase == ServicePhase::Filling || phase == ServicePhase::Settling ||
       phase == ServicePhase::Fault) &&
      scale.usable() && station.tareCaptured()) {
    object["manualDoseMass"] = station.ingredientMass(scale.grossMass);
  } else if (manual && phase == ServicePhase::Ready) {
    object["manualDoseMass"] = lastManualDoseMass;
  } else {
    object["manualDoseMass"] = nullptr;
  }
  JsonArray warnings = object["doseWarnings"].to<JsonArray>();
  for (const auto& warning : doseWarnings) {
    JsonObject entry = warnings.add<JsonObject>();
    entry["id"] = warning.id;
    entry["orderId"] = warning.orderId;
    entry["pump"] = warning.dose.pump;
    entry["target"] = warning.dose.target;
    entry["mass"] = warning.dose.measured;
  }
  JsonArray returns = object["returns"].to<JsonArray>();
  uint32_t remaining = 0;
  for (int p = 1; p <= hw::PUMP_SLOTS; ++p) {
    uint32_t ms = station.returnRemaining(p, millis());
    if (!ms) {
      continue;
    }
    JsonObject job = returns.add<JsonObject>();
    job["pump"] = p;
    job["remainingMs"] = ms;
    remaining = std::max(remaining, ms);
  }
  object["returnRemainingMs"] = remaining;
  JsonArray motors = object["motorStates"].to<JsonArray>();
  for (int p = 1; p <= hw::PUMP_SLOTS; ++p) {
    const auto& output = appliedOutputs[p - 1];
    JsonObject motor = motors.add<JsonObject>();
    motor["pump"] = p;
    motor["direction"] = output.in1 ? "forward" : output.in2 ? "reverse" : "stopped";
    motor["pwm"] = std::max(output.in1, output.in2);
  }
  if (calibrated() && station.tareCaptured()) {
    object["glassTare"] = station.glassTare();
  } else {
    object["glassTare"] = nullptr;
  }
  object["priming"] = station.priming();
  object["configurationAllowed"] = station.canConfigure();
  if (calibrated()) {
    object["mass"] = station.netMass(grossMass);
    object["measuredMass"] = station.netMass(grossMass);
    object["grossMass"] = grossMass;
  } else {
    object["mass"] = nullptr;
    object["measuredMass"] = nullptr;
    object["grossMass"] = nullptr;
  }
  if (station.calibrating() && calibrationComplete && sensorReady()) {
    object["measuredMass"] = (latestRaw - calibrationZero) / calibrationFactor;
  }
  object["massToleranceGrams"] = massTolerance();
  object["glass"] = station.glass();
  object["served"] = station.served();
  object["ingredientIndex"] = station.ingredientIndex();
  object["sensorReady"] = sensorReady();
  object["calibrationRequired"] = !calibrated();
  object["fault"] = station.fault();
  object["calibrating"] = station.calibrating();
  object["zeroCaptured"] = zeroCaptured;
  object["calibrationComplete"] = calibrationComplete;
  object["calibrationReference"] = calibrationReference;
  if (station.calibrating()) {
    JsonObject diagnostic = object["calibrationDiagnostic"].to<JsonObject>();
    const auto signal = calibrationSignal(scale.now);
    const bool ready = signal == CalibrationSignal::Stable;
    const bool referenceReady =
        ready && zeroCaptured && !calibrationComplete && referenceDetected();
    const bool canFinish = ready && calibrationComplete && calibrationPlateEmpty(true);
    const char* message = calibrationSignalMessage(signal);
    if (ready && calibrationComplete && !canFinish) {
      message = "Retirez la masse de référence du plateau.";
    } else if (ready && zeroCaptured && !calibrationComplete && !referenceReady) {
      message = "Posez la masse de référence. Aucun écart suffisant avec le zéro n’est mesuré.";
    }
    diagnostic["message"] = message;
    const bool recentSamples =
        signal != CalibrationSignal::Missing && signal != CalibrationSignal::Saturated;
    diagnostic["samples"] = recentSamples ? sampleCount : 0;
    diagnostic["requiredSamples"] = MIN_READY_SAMPLES;
    if (recentSamples && sampleCount) {
      diagnostic["rawRange"] = rawRange();
    }
    diagnostic["canCaptureZero"] = ready && !zeroCaptured;
    diagnostic["canCaptureReference"] = referenceReady;
    diagnostic["canFinish"] = canFinish;
  } else {
    object["calibrationDiagnostic"] = nullptr;
  }
  JsonArray calibrationLog = object["calibrationEvents"].to<JsonArray>();
  for (const auto& event : calibrationEvents) {
    JsonObject entry = calibrationLog.add<JsonObject>();
    entry["id"] = event.id;
    entry["message"] = event.message;
    entry["incident"] = event.incident;
  }
  object["configRevision"] = configuration["revision"];
  JsonArray orders = object["queue"].to<JsonArray>();
  for (const auto& order : queue) {
    appendOrder(orders.add<JsonObject>(), order);
  }
}
void sendJson(int status, JsonDocument& value, StateLock& guard) {
  String body;
  serializeJson(value, body);
  guard.release();
  server.sendHeader("Cache-Control", "no-store");
  server.send(status, "application/json; charset=utf-8", body);
}
void sendState(StateLock& guard) {
  JsonDocument result;
  appendState(result.to<JsonObject>());
  sendJson(200, result, guard);
}
void sendError(StateLock& guard, int status, const String& error) {
  JsonDocument result;
  result["error"] = error;
  sendJson(status, result, guard);
}
bool readBody(JsonDocument& value, StateLock& guard) {
  if (server.arg("plain").length() > MAX_CONFIG_BYTES ||
      deserializeJson(value, server.arg("plain"))) {
    sendError(guard, 400, "Requête JSON invalide ou trop volumineuse.");
    return false;
  }
  return true;
}
bool pendingIngredientsExist(JsonDocument& next) {
  for (const auto& order : queue) {
    for (JsonObjectConst item : order.recipe["ingredients"].as<JsonArrayConst>()) {
      if (next["liquids"][item["liquid"].as<String>()].isNull()) {
        return false;
      }
    }
  }
  return true;
}
// Adaptateurs HTTP : validation, transaction NVS et instantané sous verrou.
void handleInfo() {
  StateLock guard;
  JsonDocument result;
  result["device"] = "code-cocktails-esp32";
  result["version"] = 3;
  result["firmwareVersion"] = FIRMWARE_VERSION;
  result["storage"] = "nvs";
  result["pumpWiring"] = true;
  sendJson(200, result, guard);
}

void handleState() {
  StateLock guard;
  sendState(guard);
}

void handleConfigRead() {
  StateLock guard;
  sendJson(200, configuration, guard);
}

void handleConfigWrite() {
  StateLock guard;
  JsonDocument next;
  const char* reason = nullptr;
  if (!readBody(next, guard)) {
    return;
  }
  if (next["massToleranceGrams"].isUnbound()) {
    next["massToleranceGrams"] = massTolerance();
  }
  for (JsonObject pump : next["pumps"].as<JsonArray>()) {
    if (pump["wiring"].isUnbound() && pump["number"].is<int>()) {
      const auto previous = pumpSettings(configuration["pumps"], pump["number"].as<int>());
      if (!previous["wiring"].isUnbound()) {
        pump["wiring"].set(previous["wiring"]);
      }
    }
  }
  if (!station.canConfigure()) {
    sendError(
        guard, 409,
        "Libérez le plateau et attendez la fin des retours avant d’enregistrer les réglages.");
    return;
  }
  PumpWiringMap nextWiring;
  if (!validateConfig(next, reason, &nextWiring)) {
    sendError(guard, 400, reason);
    return;
  }
  if (next["revision"] != configuration["revision"]) {
    sendError(guard, 409, "Les réglages ont été modifiés. Rechargez-les avant d’enregistrer.");
    return;
  }
  const bool wiringChanged = nextWiring != pumpWiring;
  if (wiringChanged && !queue.empty()) {
    sendError(guard, 409, "Libérez la file de commandes avant de modifier le câblage.");
    return;
  }
  if (!pendingIngredientsExist(next)) {
    sendError(guard, 409, "Un ingrédient est encore utilisé par une commande.");
    return;
  }
  // Les coefficients se modifient uniquement par le parcours d’étalonnage.
  String currentCal, nextCal;
  serializeJson(configuration["calibration"], currentCal);
  serializeJson(next["calibration"], nextCal);
  if (currentCal != nextCal) {
    sendError(guard, 400, "Utilisez l’étalonnage pour modifier la balance.");
    return;
  }
  next["revision"] = configuration["revision"].as<uint32_t>() + 1;
  if (!storageReady || !store.save(next)) {
    sendError(guard, 500,
              "Échec de sauvegarde en mémoire persistante. Les anciens réglages sont conservés.");
    return;
  }
  configuration = std::move(next);
  if (wiringChanged) {
    configurePumpPins(nextWiring);
  }
  for (auto& order : queue) {
    order.plan =
        buildRecipePlan(configuration.as<JsonObjectConst>(), order.recipe.as<JsonObjectConst>());
  }
  sendJson(200, configuration, guard);
}

void handleOrderCreate() {
  StateLock guard;
  if (station.motorTest()) {
    sendError(guard, 409, "Attendez la fin de l’essai moteur pour commander.");
    return;
  }
  JsonDocument request;
  if (!readBody(request, guard)) {
    return;
  }
  if (!text(request["name"], 24) || !text(request["clientId"], 64) ||
      !text(request["recipeId"], 64)) {
    sendError(guard, 400, "Commande invalide.");
    return;
  }
  if (!queue.empty() && queue.front().manual) {
    sendError(guard, 409, "Retirez le verre du dosage manuel pour reprendre les commandes.");
    return;
  }
  String name = request["name"].as<String>();
  name.trim();
  if (!name.length() || queue.size() >= MAX_ORDERS) {
    sendError(guard, 409,
              queue.size() >= MAX_ORDERS ? "La file est pleine." : "Indiquez un prénom.");
    return;
  }
  JsonObjectConst recipe;
  for (JsonObjectConst item : configuration["recipes"].as<JsonArrayConst>()) {
    if (item["id"] == request["recipeId"]) {
      recipe = item;
      break;
    }
  }
  const RecipePlan plan = buildRecipePlan(configuration.as<JsonObjectConst>(), recipe);
  if (recipe.isNull() || !plan.valid()) {
    sendError(guard, 409, "Cette recette n’a pas tous ses ingrédients sur une pompe.");
    return;
  }
  queue.emplace_back();
  auto& order = queue.back();
  order.id = nextOrderId++;
  order.recipeId = request["recipeId"].as<String>();
  order.name = name;
  order.clientId = request["clientId"].as<String>();
  order.recipe.set(recipe);
  order.plan = plan;
  JsonDocument result;
  appendOrder(result["order"].to<JsonObject>(), order);
  appendState(result["state"].to<JsonObject>());
  sendJson(200, result, guard);
}

void handleStop() {
  StateLock guard;
  failStation("Arrêt demandé. Retirez et videz le verre avant de réarmer.");
  sendState(guard);
}

void handleMotorTestStart() {
  StateLock guard;
  JsonDocument request;
  if (!readBody(request, guard)) {
    return;
  }
  const int pump = request["pump"].as<int>();
  const int pwm = request["pwm"].as<int>();
  const String direction = request["direction"].as<String>();
  if (!request["pump"].is<int>() || pump < 1 || pump > hw::PUMP_SLOTS ||
      !request["pwm"].is<int>() || pwm < 1 || pwm > 255 ||
      (direction != "forward" && direction != "reverse")) {
    sendError(guard, 400, "Choisissez une pompe, un sens et un PWM entre 1 et 255.");
    return;
  }
  if (pumpSettings(configuration["pumps"], pump).isNull()) {
    sendError(guard, 409, "Cette pompe n’est pas configurée.");
    return;
  }
  if (!queue.empty() || !station.startMotorTest(observation(), pump, static_cast<uint8_t>(pwm),
                                                direction == "reverse")) {
    sendError(guard, 409, "L’essai exige une station au repos, une file et un plateau vides.");
    return;
  }
  sendState(guard);
}

void handleMotorTestStop() {
  StateLock guard;
  if (station.stopMotorTest()) {
    allOff();
  }
  sendState(guard);
}

void handleFaultReset() {
  StateLock guard;
  if (!storageReady) {
    sendError(guard, 500, "Mémoire persistante indisponible. Vérifiez la station.");
    return;
  }
  if (!station.resetFault(observation())) {
    sendError(guard, 409, "Relâchez l’arrêt d’urgence et videz le plateau avant de réarmer.");
    return;
  }
  if (!queue.empty() && queue.front().manual) {
    manualMasses = {};
    manualLiquids = {};
    lastManualDoseMass = 0;
    manualRecipeOrderId = 0;
    manualLiquids[queue.front().plan.ingredients[0].pump - 1] =
        queue.front().recipe["ingredients"][0]["liquid"].as<String>();
  }
  sendState(guard);
}

void handleResume() {
  StateLock guard;
  if (server.hasArg("plain")) {
    JsonDocument request;
    if (!readBody(request, guard)) {
      return;
    }
    if (!request["orderId"].isUnbound() &&
        (!request["orderId"].is<uint32_t>() || queue.empty() ||
         request["orderId"].as<uint32_t>() != queue.front().id)) {
      sendError(guard, 409, "La commande a changé.");
      return;
    }
  }
  if (!storageReady || queue.empty() || !station.resume(observation())) {
    sendError(guard, 409,
              "Reprise indisponible. Gardez le verre en place et attendez la stabilité, ou "
              "recommencez avec un verre vide.");
    return;
  }
  sendState(guard);
}

void handleManualTakeover() {
  StateLock guard;
  JsonDocument request;
  if (!readBody(request, guard)) {
    return;
  }
  const auto scale = observation();
  const bool ready = station.phase() == ServicePhase::Ready;
  if (!storageReady || queue.empty() || queue.front().manual ||
      !request["orderId"].is<uint32_t>() || request["orderId"].as<uint32_t>() != queue.front().id ||
      !station.canTakeOver(scale)) {
    sendError(guard, 409,
              "La commande ne peut pas passer en manuel. Vérifiez le verre et la balance.");
    return;
  }
  auto& order = queue.front();
  const size_t active = ready ? order.plan.count - 1 : station.ingredientIndex();
  if (active >= order.plan.count || !station.takeOver(scale)) {
    sendError(guard, 409, "La dose en cours est indisponible.");
    return;
  }
  allOff();
  manualMasses = order.measured;
  manualLiquids = {};
  const auto ingredients = order.recipe["ingredients"].as<JsonArrayConst>();
  for (size_t i = 0; i <= active; ++i) {
    manualLiquids[order.plan.ingredients[i].pump - 1] = ingredients[i]["liquid"].as<String>();
  }
  JsonDocument activeIngredient;
  activeIngredient.set(ingredients[active]);
  order.recipe["ingredients"].to<JsonArray>().add(activeIngredient.as<JsonObjectConst>());
  order.plan.ingredients[0] = order.plan.ingredients[active];
  order.plan.count = 1;
  order.manual = true;
  manualRecipeOrderId = ready ? order.id : 0;
  lastManualDoseMass = ready ? manualMasses[order.plan.ingredients[0].pump - 1] : 0;
  sendState(guard);
}

void handleManualDose() {
  StateLock guard;
  JsonDocument request;
  if (!readBody(request, guard)) {
    return;
  }
  if (!text(request["liquid"], 64) || !number(request["grams"], 1, 500)) {
    sendError(guard, 400, "Choisissez un ingrédient et une dose entre 1 et 500 g.");
    return;
  }
  const bool newGlass = queue.empty();
  if (!storageReady || (!newGlass && !queue.front().manual)) {
    sendError(guard, 409, "Attendez que la station soit disponible et la file vide.");
    return;
  }
  const String liquid = request["liquid"].as<String>();
  Order order;
  order.manual = true;
  order.name = "Dosage manuel";
  order.recipe["name"] = configuration["liquids"][liquid]["name"].as<String>();
  order.recipe["code"] = "manuel";
  order.recipe["color"] = "green";
  JsonObject ingredient = order.recipe["ingredients"].to<JsonArray>().add<JsonObject>();
  ingredient["liquid"] = liquid;
  ingredient["grams"] = request["grams"].as<float>();
  order.plan =
      buildRecipePlan(configuration.as<JsonObjectConst>(), order.recipe.as<JsonObjectConst>());
  if (!order.plan.valid()) {
    sendError(guard, 409, "Cet ingrédient n’est pas affecté à une pompe disponible.");
    return;
  }
  if (!station.startManual(observation(), order.plan)) {
    sendError(guard, 409,
              "Vérifiez que le verre est stable, que la pompe est libre et que le total ne dépasse "
              "pas 500 g.");
    return;
  }
  order.id = nextOrderId++;
  lastManualDoseMass = 0;
  manualRecipeOrderId = 0;
  if (newGlass) {
    manualMasses = {};
    manualLiquids = {};
  }
  manualLiquids[order.plan.ingredients[0].pump - 1] = liquid;
  if (newGlass) {
    queue.push_back(std::move(order));
  } else {
    queue.front() = std::move(order);
  }
  sendState(guard);
}

void handleManualFinish() {
  StateLock guard;
  if (server.hasArg("plain")) {
    JsonDocument request;
    if (!readBody(request, guard)) {
      return;
    }
    if (!request["orderId"].isUnbound() &&
        (!request["orderId"].is<uint32_t>() || queue.empty() ||
         request["orderId"].as<uint32_t>() != queue.front().id)) {
      sendError(guard, 409, "Le versement a changé. Vérifiez la pompe active.");
      return;
    }
  }
  if (queue.empty() || !queue.front().manual || !station.finishManual(millis())) {
    sendError(guard, 409, "Aucun versement manuel en cours.");
    return;
  }
  auto outputs = appliedOutputs;
  for (auto& output : outputs) {
    output.in1 = 0;
  }
  applyPumpOutputs(outputs);
  sendState(guard);
}

void handleCalibrationStart() {
  StateLock guard;
  JsonDocument request;
  if (!readBody(request, guard)) {
    return;
  }
  if (!number(request["referenceGrams"], 10, 2000)) {
    logCalibration("Démarrage refusé : masse de référence hors de la plage de 10 à 2 000 g.", true);
    sendError(guard, 400, "Choisissez une masse de référence entre 10 et 2 000 g.");
    return;
  }
  if (!station.startCalibration(observation())) {
    sendError(guard, 409, "Un étalonnage est déjà en cours.");
    return;
  }
  allOff();
  zeroCaptured = calibrationComplete = false;
  calibrationFactor = 0;
  calibrationTimestamp = "";
  calibrationReference = request["referenceGrams"].as<double>();
  prepareCalibrationCapture();
  logCalibration("Étalonnage démarré. Préparation de la capture du zéro.");
  if (*station.fault()) {
    logCalibration(station.fault(), true);
  }
  sendState(guard);
}

void rejectCalibration(StateLock& guard, const char* message, int status = 409) {
  logCalibration(message, true);
  sendError(guard, status, message);
}

void handleCalibrationZero() {
  StateLock guard;
  if (!station.calibrating() || zeroCaptured) {
    rejectCalibration(guard, "Capture du zéro indisponible à cette étape.");
    return;
  }
  if (!stableRaw()) {
    rejectCalibration(guard, calibrationSignalMessage(calibrationSignal()));
    return;
  }
  calibrationZero = averageRaw();
  calibrationZeroRange = rawRange();
  zeroCaptured = true;
  prepareCalibrationCapture();
  logCalibration("Zéro capturé. Posez la masse de référence.");
  sendState(guard);
}

void handleCalibrationReference() {
  StateLock guard;
  JsonDocument request;
  if (!readBody(request, guard)) {
    return;
  }
  if (!text(request["calibratedAt"], 32)) {
    rejectCalibration(guard, "Horodatage d’étalonnage invalide. Rechargez la page.", 400);
    return;
  }
  if (!station.calibrating() || !zeroCaptured || calibrationComplete) {
    rejectCalibration(guard, "Capture de la référence indisponible à cette étape.");
    return;
  }
  if (!stableRaw()) {
    rejectCalibration(guard, calibrationSignalMessage(calibrationSignal()));
    return;
  }
  if (!referenceDetected()) {
    rejectCalibration(guard,
                      "La masse de référence n’est pas détectée ou son signal est trop faible.");
    return;
  }
  const double factor = (averageRaw() - calibrationZero) / calibrationReference;
  if (std::fabs(factor) < .001 || std::fabs(factor) > 10000000) {
    rejectCalibration(guard,
                      "Coefficient d’étalonnage hors limites. Vérifiez la référence choisie.");
    return;
  }
  if (std::max(calibrationZeroRange, rawRange()) / std::fabs(factor) >= massTolerance()) {
    rejectCalibration(guard,
                      "Les captures dépassent la tolérance. Vérifiez la balance et recommencez si "
                      "le zéro a bougé.");
    return;
  }
  calibrationFactor = factor;
  calibrationTimestamp = request["calibratedAt"].as<String>();
  calibrationComplete = true;
  prepareCalibrationCapture();
  logCalibration("Référence mesurée. Retirez la masse avant d’enregistrer l’étalonnage.");
  sendState(guard);
}

void cancelCalibration(StateLock& guard) {
  if (!station.finishCalibration(!emergencyActive() && calibrationPlateEmpty(false))) {
    rejectCalibration(guard, "Aucun étalonnage en cours.");
    return;
  }
  allOff();
  logCalibration("Étalonnage annulé. Le réglage précédent est conservé.");
  if (station.phase() == ServicePhase::Fault) {
    logCalibration(station.fault(), true);
  }
  zeroCaptured = calibrationComplete = false;
  sendState(guard);
}

void handleCalibrationCancel() {
  StateLock guard;
  cancelCalibration(guard);
}

void sendConfigurationState(StateLock& guard) {
  JsonDocument result;
  result["configuration"].set(configuration);
  appendState(result["state"].to<JsonObject>());
  sendJson(200, result, guard);
}

void handleManualRecipeSave() {
  StateLock guard;
  JsonDocument request;
  if (!readBody(request, guard)) {
    return;
  }
  if (!text(request["name"], 48) || !request["orderId"].is<uint32_t>()) {
    sendError(guard, 400, "Indiquez le nom du cocktail mesuré.");
    return;
  }
  if (request["orderId"].as<uint32_t>() != manualRecipeOrderId || !canStoreManualRecipe()) {
    sendError(guard, 409, "Retrouvez la composition mesurée et attendez l’arrêt des pompes.");
    return;
  }

  JsonDocument next = configuration;
  const uint32_t revision = configuration["revision"].as<uint32_t>() + 1;
  next["revision"] = revision;
  JsonObject recipe = next["recipes"].as<JsonArray>().add<JsonObject>();
  String name = request["name"].as<String>();
  name.trim();
  recipe["id"] = String("manuel-") + String(revision);
  recipe["name"] = name;
  recipe["description"] = "";
  recipe["tag"] = "";
  recipe["code"] = "mix";
  recipe["color"] = "green";
  recipe["illustration"] = "highball";
  JsonArray categories = next["categories"].as<JsonArray>();
  if (!categories.size()) {
    JsonObject category = categories.add<JsonObject>();
    category["id"] = "cocktails";
    category["name"] = "Cocktails";
  }
  recipe["family"] = categories[0]["id"];
  JsonArray doses = recipe["ingredients"].to<JsonArray>();
  if (request["ingredients"].isUnbound()) {
    for (size_t i = 0; i < manualMasses.size(); ++i) {
      const double grams = measuredRecipeGrams(manualMasses[i]);
      if (grams >= limits::MIN_RECIPE_DOSE_G) {
        JsonObject dose = doses.add<JsonObject>();
        dose["liquid"] = manualLiquids[i];
        dose["grams"] = grams;
      }
    }
  } else {
    const auto edited = request["ingredients"].as<JsonArrayConst>();
    if (edited.isNull() || edited.size() > manualMasses.size()) {
      sendError(guard, 400, "Indiquez les quantités des ingrédients mesurés.");
      return;
    }
    for (JsonObjectConst dose : edited) {
      const String liquid = dose["liquid"].as<String>();
      const auto found = std::find(manualLiquids.begin(), manualLiquids.end(), liquid);
      if (!text(dose["liquid"], 64) || found == manualLiquids.end() ||
          measuredRecipeGrams(manualMasses[found - manualLiquids.begin()]) <
              limits::MIN_RECIPE_DOSE_G) {
        sendError(guard, 400, "Seuls les ingrédients mesurés peuvent être enregistrés.");
        return;
      }
      doses.add(dose);
    }
  }
  const char* reason = nullptr;
  if (!validateConfig(next, reason)) {
    sendError(guard, 400, reason);
    return;
  }
  if (!store.save(next)) {
    sendError(guard, 500, "Le cocktail n’a pas pu être enregistré en mémoire persistante.");
    return;
  }
  configuration = std::move(next);
  sendConfigurationState(guard);
}

void handleCalibrationFinish() {
  StateLock guard;
  if (!calibrationComplete && station.calibrating()) {
    cancelCalibration(guard);  // Compatibilité avec l'ancien bouton Quitter.
    return;
  }
  if (!station.calibrating() || !calibrationComplete) {
    rejectCalibration(guard, "Capturez le zéro et la référence avant d’enregistrer.");
    return;
  }
  if (!stableRaw()) {
    rejectCalibration(guard, calibrationSignalMessage(calibrationSignal()));
    return;
  }
  if (!calibrationPlateEmpty(true)) {
    rejectCalibration(guard, "Retirez la masse de référence avant d’enregistrer.");
    return;
  }
  JsonDocument next = configuration;
  next["calibration"]["zeroRaw"] = calibrationZero;
  next["calibration"]["countsPerGram"] = calibrationFactor;
  next["calibration"]["referenceGrams"] = calibrationReference;
  next["calibration"]["calibratedAt"] = calibrationTimestamp;
  next["revision"] = configuration["revision"].as<uint32_t>() + 1;
  const char* reason = nullptr;
  if (!validateConfig(next, reason) || !storageReady || !store.save(next)) {
    rejectCalibration(guard, "Étalonnage non enregistré. Le réglage précédent est conservé.", 500);
    return;
  }
  configuration = std::move(next);
  grossMass = rawToGrams(latestRaw);
  allOff();
  station.finishCalibration(!emergencyActive());
  zeroCaptured = calibrationComplete = false;
  logCalibration("Plateau vide confirmé. Étalonnage enregistré.");
  sendConfigurationState(guard);
}

void handleMassTolerance() {
  StateLock guard;
  JsonDocument request;
  if (!readBody(request, guard)) {
    return;
  }
  const auto grams = request["massToleranceGrams"];
  if (!number(grams, limits::MIN_MASS_TOLERANCE_G, limits::MAX_MASS_TOLERANCE_G)) {
    rejectCalibration(guard, "Choisissez une tolérance de masse entre 0,05 et 2 g.", 400);
    return;
  }
  if (station.phase() == ServicePhase::Filling || station.phase() == ServicePhase::Settling ||
      station.motorTest() || calibrationComplete) {
    rejectCalibration(
        guard,
        "Attendez la fin du dosage, de l’essai ou de l’étalonnage avant de changer la tolérance.");
    return;
  }
  const double tolerance = grams.as<double>();
  if (tolerance == massTolerance()) {
    sendConfigurationState(guard);
    return;
  }
  JsonDocument next = configuration;
  next["massToleranceGrams"] = tolerance;
  next["revision"] = configuration["revision"].as<uint32_t>() + 1;
  const char* reason = nullptr;
  if (!validateConfig(next, reason) || !storageReady || !store.save(next)) {
    rejectCalibration(guard, "Tolérance non enregistrée. La valeur précédente est conservée.", 500);
    return;
  }
  configuration = std::move(next);
  logCalibration("Tolérance de masse enregistrée.");
  sendConfigurationState(guard);
}

void serveCarlosAudio() {
  File file = LittleFS.open("/carlos.mp3", "r");
  if (!file || !file.size()) {
    server.send(404, "text/plain", "Piste audio indisponible.");
    return;
  }
  server.sendHeader("Accept-Ranges", "bytes");
  server.sendHeader("Cache-Control", "no-cache");
  const size_t size = file.size();
  const String range = server.header("Range");
  if (range.isEmpty()) {
    server.streamFile(file, "audio/mpeg");
    return;
  }

  const int separator = range.indexOf('-', 6);
  const String first = separator >= 0 ? range.substring(6, separator) : String();
  const String last = separator >= 0 ? range.substring(separator + 1) : String();
  const auto digits = [](const String& value) {
    for (size_t i = 0; i < value.length(); ++i) {
      if (value[i] < '0' || value[i] > '9') {
        return false;
      }
    }
    return true;
  };
  size_t start = first.toInt();
  size_t end = last.isEmpty() ? size - 1 : std::min(size - 1, size_t(last.toInt()));
  if (first.isEmpty()) {
    start = size - std::min(size, size_t(last.toInt()));
    end = size - 1;
  }
  if (!range.startsWith("bytes=") || separator < 0 || !digits(first) || !digits(last) ||
      start > end || !file.seek(start)) {
    server.sendHeader("Content-Range", "bytes */" + String(size));
    server.send(416, "text/plain", "");
    return;
  }
  size_t remaining = end - start + 1;
  server.sendHeader("Content-Range",
                    "bytes " + String(start) + "-" + String(end) + "/" + String(size));
  server.setContentLength(remaining);
  server.send(206, "audio/mpeg", "");
  auto client = server.client();
  uint8_t buffer[1024];
  while (remaining && client.connected()) {
    const size_t chunk = file.read(buffer, std::min(remaining, sizeof(buffer)));
    if (!chunk || client.write(buffer, chunk) != chunk) {
      break;
    }
    remaining -= chunk;
  }
}

void configureApi() {
  const char* headers[] = {"Range"};
  server.collectHeaders(headers, 1);
  server.on("/carlos.mp3", HTTP_GET, serveCarlosAudio);
  server.on("/api/info", HTTP_GET, handleInfo);
  server.on("/api/state", HTTP_GET, handleState);
  server.on("/api/config", HTTP_GET, handleConfigRead);
  server.on("/api/config", HTTP_PUT, handleConfigWrite);
  server.on("/api/orders", HTTP_POST, handleOrderCreate);
  server.on("/api/stop", HTTP_POST, handleStop);
  server.on("/api/motor-test/start", HTTP_POST, handleMotorTestStart);
  server.on("/api/motor-test/stop", HTTP_POST, handleMotorTestStop);
  server.on("/api/reset-fault", HTTP_POST, handleFaultReset);
  server.on("/api/resume", HTTP_POST, handleResume);
  server.on("/api/manual/dose", HTTP_POST, handleManualDose);
  server.on("/api/manual/takeover", HTTP_POST, handleManualTakeover);
  server.on("/api/manual/finish", HTTP_POST, handleManualFinish);
  server.on("/api/manual/recipe", HTTP_POST, handleManualRecipeSave);
  server.on("/api/calibration/start", HTTP_POST, handleCalibrationStart);
  server.on("/api/calibration/zero", HTTP_POST, handleCalibrationZero);
  server.on("/api/calibration/reference", HTTP_POST, handleCalibrationReference);
  server.on("/api/calibration/finish", HTTP_POST, handleCalibrationFinish);
  server.on("/api/calibration/cancel", HTTP_POST, handleCalibrationCancel);
  server.on("/api/scale/tolerance", HTTP_POST, handleMassTolerance);
}

String contentType(const String& path) {
  if (path.endsWith(".html")) {
    return "text/html; charset=utf-8";
  }
  if (path.endsWith(".js")) {
    return "application/javascript; charset=utf-8";
  }
  if (path.endsWith(".css")) {
    return "text/css; charset=utf-8";
  }
  if (path.endsWith(".svg")) {
    return "image/svg+xml";
  }
  return "application/octet-stream";
}
void handleOther() {
  String uri = server.uri();
  if (server.method() == HTTP_POST && uri.startsWith("/api/orders/") && uri.endsWith("/cancel")) {
    String number = uri.substring(12, uri.length() - 7);
    uint32_t id = number.toInt();
    StateLock guard;
    auto found = std::find_if(queue.begin(), queue.end(),
                              [&](const Order& order) { return order.id == id; });
    const bool atHead = found == queue.begin();
    const bool waiting = station.phase() == ServicePhase::Waiting;
    if (found == queue.end() ||
        (atHead && (found->manual || (!waiting && !station.calibrating())))) {
      sendError(guard, 409, "Cette commande ne peut plus être annulée.");
      return;
    }
    if (atHead && waiting) {
      std::array<uint8_t, hw::PUMP_SLOTS> pwm{};
      for (JsonObjectConst pump : configuration["pumps"].as<JsonArrayConst>()) {
        pwm[pump["number"].as<int>() - 1] = pump["pwm"].as<uint8_t>();
      }
      allOff();
      station.beginCancellationReturn(observation(), pwm);
    }
    queue.erase(found);
    JsonDocument result;
    result["cancelled"] = true;
    appendState(result["state"].to<JsonObject>());
    sendJson(200, result, guard);
    return;
  }
  if (uri.startsWith("/api/")) {
    server.send(404, "application/json", "{\"error\":\"Route inconnue.\"}");
    return;
  }
  if (uri == "/") {
    uri = "/index.html";
  }
  if (uri.indexOf("..") >= 0 || !LittleFS.exists(uri)) {
    server.send(404, "text/plain; charset=utf-8",
                "Fichier absent. Téléversez le système de fichiers LittleFS.");
    return;
  }
  File file = LittleFS.open(uri, "r");
  server.sendHeader("Cache-Control", "no-cache");
  server.streamFile(file, contentType(uri));
  file.close();
}
}  // namespace

void setup() {
  Serial.begin(115200);
  for (auto pin : hw::MOTOR_OUTPUT_PINS) {
    pinMode(pin, INPUT_PULLDOWN);
  }
  for (int channel = 0; channel < hw::PUMP_SLOTS * 2; ++channel) {
    ledcSetup(channel, hw::PWM_HZ, 8);
  }
  pinMode(hw::EMERGENCY_PIN, INPUT);  // GPIO34 : résistance de rappel EXTERNE de 10 kΩ.
  allOff();
  stateMutex = xSemaphoreCreateMutex();
  if (!stateMutex) {
    Serial.println("Mutex indisponible ; moteurs arrêtés.");
    while (true) {
      delay(1000);
    }
  }
  storageReady = store.begin();
  bool restored = storageReady && store.load(configuration);
  const bool needsRecovery = storageReady && !restored && store.hasStoredData();
  if (needsRecovery) {
    storageReady = false;
  }
  if (restored && store.needsMigration()) {
    configuration["revision"] = configuration["revision"].as<uint32_t>() + 1;
    storageReady = store.save(configuration);
  }
  if (!restored) {
    deserializeJson(configuration, DEFAULT_CONFIG);
    configuration["calibration"]["zeroRaw"] = 0;
    configuration["calibration"]["countsPerGram"] = 1;
    if (storageReady) {
      storageReady = store.save(configuration);
    }
  }
  const char* validationError = nullptr;
  PumpWiringMap initialWiring;
  if (!validateConfig(configuration, validationError, &initialWiring)) {
    Serial.println(validationError);
    while (true) {
      allOff();
      delay(1000);
    }
  }
  configurePumpPins(initialWiring);
  if (!storageReady) {
    failStation(needsRecovery ? "Réglages mémorisés illisibles. Une restauration est nécessaire."
                              : "Mémoire persistante indisponible. Vérifiez la partition NVS.");
  }
  scale.begin(hw::SCALE_DATA, hw::SCALE_CLOCK);
  if (!LittleFS.begin(false)) {
    Serial.println("LittleFS absent. Téléverser les fichiers web ; aucun formatage automatique.");
  }
  xTaskCreatePinnedToCore(controlTask, "dosage", 8192, nullptr, 3, nullptr, 1);
  WiFi.mode(WIFI_AP);
  // SSID ouvert, volontairement sans mot de passe.
  if (!WiFi.softAP(hw::WIFI_SSID, nullptr, 1, false, 4)) {
    StateLock guard;
    failStation("Point d’accès Wi-Fi indisponible.");
  }
  Serial.print("Wi-Fi : ");
  Serial.println(hw::WIFI_SSID);
  Serial.print("Interface : http://");
  Serial.println(WiFi.softAPIP());
  configureApi();
  server.onNotFound(handleOther);
  server.begin();
}
void loop() {
  server.handleClient();
  delay(2);
}
