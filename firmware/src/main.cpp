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
#include "StationControl.hpp"

using namespace cocktail;

namespace {
constexpr size_t SAMPLE_WINDOW = 16;
constexpr size_t MIN_READY_SAMPLES = 12;
constexpr size_t MAX_ORDERS = 12;
constexpr float STABLE_RANGE_G = 1.5f;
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
};
std::deque<Order> queue;
uint32_t nextOrderId = 1;
bool zeroCaptured = false, calibrationComplete = false, storageReady = false;
float grossMass = 0;
long latestRaw = 0, samples[SAMPLE_WINDOW] = {};
size_t sampleCount = 0, sampleCursor = 0;
uint32_t lastSampleAt = 0;
double calibrationZero = 0, calibrationReference = 200;
StationControl station;
PumpOutputs appliedOutputs{};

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
bool stableWeight(uint32_t now = millis()) {
  return sensorReady(now) &&
         rawRange() / std::fabs(configuration["calibration"]["countsPerGram"].as<double>()) <
             STABLE_RANGE_G;
}
bool stableRaw() {
  return sensorReady() && rawRange() < STABLE_RAW_RANGE;
}
bool emergencyActive() {
  return digitalRead(hw::EMERGENCY_PIN) != LOW;
}
void allOff() {
  appliedOutputs = {};
  for (int channel = 0; channel < hw::PUMP_SLOTS * 2; channel++) {
    ledcWrite(channel, 0);
  }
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
          emergencyActive()};
}
void applyPumpOutputs(const PumpOutputs& outputs) {
  // Deux passes : éteindre les sens opposés avant d'activer une nouvelle sortie.
  for (int i = 0; i < hw::PUMP_SLOTS; ++i) {
    if (!outputs[i].in1) {
      ledcWrite(i * 2, 0);
    }
    if (!outputs[i].in2) {
      ledcWrite(i * 2 + 1, 0);
    }
  }
  for (int i = 0; i < hw::PUMP_SLOTS; ++i) {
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
  if (!scale.poll(latestRaw)) {
    return;
  }
  // Les extrêmes 24 bits indiquent un pont débranché ou saturé.
  if (latestRaw <= -SATURATION_RAW || latestRaw >= SATURATION_RAW) {
    if (!station.calibrating()) {
      failStation("Capteur débranché ou saturé.");
    }
    return;
  }
  samples[sampleCursor] = latestRaw;
  sampleCursor = (sampleCursor + 1) % SAMPLE_WINDOW;
  sampleCount = std::min<size_t>(sampleCount + 1, SAMPLE_WINDOW);
  lastSampleAt = millis();
  grossMass = rawToGrams(latestRaw);
}

/** La tâche moteur n'attend jamais un client HTTP. Le mutex protège une transition complète. */
void controlTask(void*) {
  for (;;) {
    {
      StateLock guard;
      pollScale();
      const auto result =
          station.update(observation(), queue.empty() ? nullptr : &queue.front().plan);
      applyPumpOutputs(result.outputs);
      if (result.collected) {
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
  object["recipe"].set(order.recipe.as<JsonObjectConst>());
}
void appendState(JsonObject object) {
  object["phase"] = phaseName(station.phase());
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
  result["storage"] = "nvs";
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
  if (!station.canConfigure()) {
    sendError(
        guard, 409,
        "Libérez le plateau et attendez la fin des retours avant d’enregistrer les réglages.");
    return;
  }
  if (!validateConfig(next, reason)) {
    sendError(guard, 400, reason);
    return;
  }
  if (next["revision"] != configuration["revision"]) {
    sendError(guard, 409, "Les réglages ont été modifiés. Rechargez-les avant d’enregistrer.");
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
  for (auto& order : queue) {
    order.plan =
        buildRecipePlan(configuration.as<JsonObjectConst>(), order.recipe.as<JsonObjectConst>());
  }
  sendJson(200, configuration, guard);
}

void handleOrderCreate() {
  StateLock guard;
  JsonDocument request;
  if (!readBody(request, guard)) {
    return;
  }
  if (!text(request["name"], 24) || !text(request["clientId"], 64) ||
      !text(request["recipeId"], 64)) {
    sendError(guard, 400, "Commande invalide.");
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
  sendState(guard);
}

void handleCalibrationStart() {
  StateLock guard;
  JsonDocument request;
  if (!readBody(request, guard)) {
    return;
  }
  if (!number(request["referenceGrams"], 10, 2000) || !station.startCalibration(observation())) {
    sendError(guard, 409, "Libérez le plateau et choisissez une référence entre 10 et 2 000 g.");
    return;
  }
  allOff();
  zeroCaptured = calibrationComplete = false;
  calibrationReference = request["referenceGrams"].as<double>();
  sendState(guard);
}

void handleCalibrationZero() {
  StateLock guard;
  if (!station.calibrating() || station.phase() == ServicePhase::Fault || calibrationComplete ||
      !stableRaw()) {
    sendError(guard, 409, "Attendez que le plateau vide soit stable.");
    return;
  }
  calibrationZero = averageRaw();
  zeroCaptured = true;
  sendState(guard);
}

void handleCalibrationReference() {
  StateLock guard;
  JsonDocument request;
  if (!readBody(request, guard)) {
    return;
  }
  double delta = averageRaw() - calibrationZero;
  if (!station.calibrating() || station.phase() == ServicePhase::Fault || !zeroCaptured ||
      calibrationComplete || !stableRaw() || std::fabs(delta) < 10 ||
      !text(request["calibratedAt"], 32)) {
    sendError(guard, 409, "Posez la référence et attendez la stabilisation.");
    return;
  }
  JsonDocument next = configuration;
  next["calibration"]["zeroRaw"] = calibrationZero;
  next["calibration"]["countsPerGram"] = delta / calibrationReference;
  next["calibration"]["referenceGrams"] = calibrationReference;
  next["calibration"]["calibratedAt"] = request["calibratedAt"];
  next["revision"] = configuration["revision"].as<uint32_t>() + 1;
  const char* reason = nullptr;
  if (!validateConfig(next, reason) || !storageReady || !store.save(next)) {
    sendError(guard, 500, "Étalonnage non enregistré. Le réglage précédent est conservé.");
    return;
  }
  configuration = std::move(next);
  calibrationComplete = true;
  grossMass = rawToGrams(latestRaw);
  JsonDocument result;
  result["configuration"].set(configuration);
  appendState(result["state"].to<JsonObject>());
  sendJson(200, result, guard);
}

void handleCalibrationFinish() {
  StateLock guard;
  const bool referenceRemoved =
      calibrationComplete || calibrated()
          ? std::fabs(grossMass) < 5
          : !zeroCaptured || std::fabs(averageRaw() - calibrationZero) < 2000;
  if (!station.calibrating() || station.phase() == ServicePhase::Fault || !sensorReady() ||
      !referenceRemoved) {
    sendError(guard, 409, "Retirez la masse de référence avant de reprendre le service.");
    return;
  }
  allOff();
  station.finishCalibration();
  zeroCaptured = calibrationComplete = false;
  sendState(guard);
}

void configureApi() {
  server.on("/api/info", HTTP_GET, handleInfo);
  server.on("/api/state", HTTP_GET, handleState);
  server.on("/api/config", HTTP_GET, handleConfigRead);
  server.on("/api/config", HTTP_PUT, handleConfigWrite);
  server.on("/api/orders", HTTP_POST, handleOrderCreate);
  server.on("/api/stop", HTTP_POST, handleStop);
  server.on("/api/reset-fault", HTTP_POST, handleFaultReset);
  server.on("/api/calibration/start", HTTP_POST, handleCalibrationStart);
  server.on("/api/calibration/zero", HTTP_POST, handleCalibrationZero);
  server.on("/api/calibration/reference", HTTP_POST, handleCalibrationReference);
  server.on("/api/calibration/finish", HTTP_POST, handleCalibrationFinish);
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
    if (found == queue.end() ||
        (found == queue.begin() && station.phase() != ServicePhase::Waiting &&
         !station.calibrating())) {
      sendError(guard, 409, "Cette commande ne peut plus être annulée.");
      return;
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
  for (int i = 0; i < hw::PUMP_SLOTS; i++) {
    digitalWrite(hw::PUMP_IN1[i], LOW);
    digitalWrite(hw::PUMP_IN2[i], LOW);
    pinMode(hw::PUMP_IN1[i], OUTPUT);
    pinMode(hw::PUMP_IN2[i], OUTPUT);
    ledcSetup(i * 2, hw::PWM_HZ, 8);
    ledcAttachPin(hw::PUMP_IN1[i], i * 2);
    ledcWrite(i * 2, 0);
    ledcSetup(i * 2 + 1, hw::PWM_HZ, 8);
    ledcAttachPin(hw::PUMP_IN2[i], i * 2 + 1);
    ledcWrite(i * 2 + 1, 0);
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
  if (!validateConfig(configuration, validationError)) {
    Serial.println(validationError);
    while (true) {
      allOff();
      delay(1000);
    }
  }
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
