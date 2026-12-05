#include <Arduino.h>
#include <WiFi.h>
#include <WebServer.h>
#include <LittleFS.h>
#include "Hx711Reader.hpp"
#include <ArduinoJson.h>
#include <deque>
#include <algorithm>
#include "HardwarePins.hpp"
#include "DefaultConfig.hpp"
#include "DoseControl.hpp"
#include "PumpReturnControl.hpp"
#include "PersistentStore.hpp"

using namespace cocktail;
static_assert(hw::PUMP_SLOTS * 2 <= 16, "Deux canaux LEDC sont requis par pompe sur ESP32-WROOM-32.");
WebServer server(80);
Hx711Reader scale;
PersistentStore store;
JsonDocument configuration;
SemaphoreHandle_t stateMutex;
struct Guard {
  bool held = true;
  Guard() { xSemaphoreTake(stateMutex, portMAX_DELAY); }
  void release() { if (held) { xSemaphoreGive(stateMutex); held = false; } }
  ~Guard() { release(); }
};
struct Order { uint32_t id; String recipeId, name, clientId; JsonDocument recipe; };
std::deque<Order> queue;
uint32_t nextOrderId = 1, served = 0;
String phase = "waiting", faultText;
bool glass = false, calibrating = false, zeroCaptured = false, calibrationComplete = false, storageReady = false;
float grossMass = 0, netMass = 0, glassTare = 0, ingredientStart = 0;
int ingredientIndex = 0;
long latestRaw = 0, samples[16] = {};
size_t sampleCount = 0, sampleCursor = 0;
uint32_t lastSampleAt = 0, stableSince = 0;
double calibrationZero = 0, calibrationReference = 200;
DoseControl dose;
PumpReturnControl pumpReturn;

bool calibrated() { return !configuration["calibration"]["calibratedAt"].isNull(); }
bool sensorReady() { return sampleCount >= 12 && millis() - lastSampleAt <= 500; }
double averageRaw() {
  if (!sampleCount) return latestRaw;
  double total = 0; for (size_t i = 0; i < sampleCount; i++) total += samples[i];
  return total / sampleCount;
}
double rawRange() {
  if (!sampleCount) return 1e9;
  auto extremes = std::minmax_element(samples, samples + sampleCount);
  return static_cast<double>(*extremes.second) - *extremes.first;
}
double rawToGrams(double raw) { return (raw - configuration["calibration"]["zeroRaw"].as<double>()) / configuration["calibration"]["countsPerGram"].as<double>(); }
bool stableWeight() { return sensorReady() && rawRange() / fabs(configuration["calibration"]["countsPerGram"].as<double>()) < 1.5; }
bool stableRaw() { return sensorReady() && rawRange() < 2000; }
bool emergencyActive() { return digitalRead(hw::EMERGENCY_PIN) != LOW; }
void allOff() { for (int channel = 0; channel < hw::PUMP_SLOTS * 2; channel++) ledcWrite(channel, 0); }
void drivePump(int number, uint8_t pwm, bool reverse = false) {
  PumpDuty outputs[hw::PUMP_SLOTS] = {};
  for (int i = 0; i < hw::PUMP_SLOTS; i++) {
    outputs[i] = pumpDuty(i + 1, number, pwm, reverse);
    // Couper les autres pompes et le sens opposé avant d’activer une sortie.
    if (!outputs[i].in1) ledcWrite(i * 2, 0);
    if (!outputs[i].in2) ledcWrite(i * 2 + 1, 0);
  }
  for (int i = 0; i < hw::PUMP_SLOTS; i++) {
    if (outputs[i].in1) ledcWrite(i * 2, outputs[i].in1);
    if (outputs[i].in2) ledcWrite(i * 2 + 1, outputs[i].in2);
  }
}
void failStation(const String& message) { allOff(); pumpReturn.cancel(); phase = "fault"; faultText = message; stableSince = 0; }
bool recipeAvailable(JsonObjectConst recipe) {
  for (JsonObjectConst item : recipe["ingredients"].as<JsonArrayConst>()) if (pumpSettings(configuration["pumps"], configuration["liquids"][item["liquid"].as<String>()]["pump"].as<int>()).isNull()) return false;
  return true;
}
void beginIngredient() {
  JsonObjectConst item = queue.front().recipe["ingredients"][ingredientIndex];
  int pump = configuration["liquids"][item["liquid"].as<String>()]["pump"];
  ingredientStart = grossMass;
  const bool needsPriming = pumpSettings(configuration["pumps"], pump)["returnToBottle"] == true;
  dose.begin(item["grams"].as<float>(), millis(), pumpSettings(configuration["pumps"], pump)["pwm"], pumpSettings(configuration["pumps"], pump)["flowMlMin"], needsPriming ? hw::PUMP_RETURN_MS + 5000 : 0);
  phase = "filling";
}
void finishIngredient() {
  allOff(); ingredientIndex++;
  if (ingredientIndex >= static_cast<int>(queue.front().recipe["ingredients"].size())) phase = "ready";
  else beginIngredient();
}

/** Tâche prioritaire : surveille le capteur et les moteurs même si le serveur HTTP attend un client. */
void controlTask(void*) {
  for (;;) {
    {
      Guard guard;
      if (emergencyActive()) {
        if (phase != "fault") failStation("Arrêt d’urgence ouvert. Vérifiez le bouton et le câblage.");
        else allOff();
      }
      if (scale.poll(latestRaw)) {
        // Les extrêmes 24 bits indiquent un pont débranché ou saturé.
        if (latestRaw <= -8388500 || latestRaw >= 8388500) {
          if (!calibrating) failStation("Capteur débranché ou saturé.");
        } else {
          samples[sampleCursor] = latestRaw;
          sampleCursor = (sampleCursor + 1) % 16;
          sampleCount = std::min<size_t>(sampleCount + 1, 16);
          lastSampleAt = millis();
          grossMass = rawToGrams(latestRaw);
          netMass = glass ? grossMass - glassTare : grossMass;
        }
      }
      if (phase == "filling" || phase == "settling") {
        if (queue.empty()) failStation("Commande indisponible.");
        else {
          JsonObjectConst item = queue.front().recipe["ingredients"][ingredientIndex];
          int pump = configuration["liquids"][item["liquid"].as<String>()]["pump"];
          const auto decision = dose.update(grossMass - ingredientStart, millis(), millis() - lastSampleAt, grossMass >= glassTare - 8 && grossMass <= 1200, emergencyActive());
          if (decision.fault) failStation(decision.fault);
          else if (decision.done) {
            allOff();
            if (pumpSettings(configuration["pumps"], pump)["returnToBottle"] == true) { pumpReturn.begin(millis(), grossMass); phase = "returning"; }
            else finishIngredient();
          } else { drivePump(pump, decision.pwm); phase = dose.settling() ? "settling" : "filling"; }
        }
      } else if (phase == "returning") {
        if (queue.empty()) failStation("Commande indisponible.");
        else {
          const auto decision = pumpReturn.update(grossMass, millis(), millis() - lastSampleAt, grossMass >= glassTare - 8 && grossMass <= 1200, emergencyActive());
          if (decision.fault) failStation(decision.fault);
          else if (decision.done) finishIngredient();
          else {
            JsonObjectConst item = queue.front().recipe["ingredients"][ingredientIndex];
            int pump = configuration["liquids"][item["liquid"].as<String>()]["pump"];
            drivePump(pump, decision.reverse ? pumpSettings(configuration["pumps"], pump)["pwm"].as<uint8_t>() : 0, true);
          }
        }
      } else if (phase == "ready") {
        allOff();
        if (!sensorReady()) failStation("Mesure de balance indisponible.");
        else if (grossMass < 5) { queue.pop_front(); served++; glass = false; phase = "waiting"; netMass = 0; stableSince = 0; }
      } else if (phase == "waiting" || phase == "stabilizing") {
        allOff();
        if (!calibrating && calibrated() && sensorReady() && !queue.empty() && recipeAvailable(queue.front().recipe.as<JsonObjectConst>()) && !emergencyActive()) {
          if (grossMass >= 15 && grossMass <= 500) {
            phase = "stabilizing"; glass = true;
            if (!stableWeight()) stableSince = 0;
            else if (!stableSince) stableSince = millis();
            else if (millis() - stableSince >= 1000) { glassTare = rawToGrams(averageRaw()); netMass = 0; ingredientIndex = 0; beginIngredient(); }
          } else { glass = false; phase = "waiting"; stableSince = 0; }
        } else { glass = sensorReady() && calibrated() && grossMass >= 15; stableSince = 0; phase = "waiting"; }
      } else allOff();
    }
    vTaskDelay(pdMS_TO_TICKS(10));
  }
}

void appendOrder(JsonObject object, const Order& order) {
  object["id"] = order.id; object["recipeId"] = order.recipeId; object["name"] = order.name; object["clientId"] = order.clientId;
  object["recipe"].set(order.recipe.as<JsonObjectConst>());
}
void appendState(JsonObject object) {
  object["phase"] = phase;
  object["returnRemainingMs"] = phase == "returning" ? pumpReturn.remaining(millis()) : 0;
  object["priming"] = phase == "filling" && dose.priming();
  if (calibrated()) {
    object["mass"] = netMass; object["measuredMass"] = calibrating ? grossMass : netMass; object["grossMass"] = grossMass;
  } else {
    object["mass"] = nullptr; object["measuredMass"] = nullptr; object["grossMass"] = nullptr;
  }
  object["glass"] = glass; object["served"] = served; object["ingredientIndex"] = ingredientIndex;
  object["sensorReady"] = sensorReady(); object["calibrationRequired"] = !calibrated(); object["fault"] = faultText;
  object["calibrating"] = calibrating; object["zeroCaptured"] = zeroCaptured; object["calibrationComplete"] = calibrationComplete;
  object["calibrationReference"] = calibrationReference; object["configRevision"] = configuration["revision"];
  JsonArray orders = object["queue"].to<JsonArray>();
  for (const auto& order : queue) appendOrder(orders.add<JsonObject>(), order);
}
void sendJson(int status, JsonDocument& value, Guard& guard) {
  String body; serializeJson(value, body); guard.release();
  server.sendHeader("Cache-Control", "no-store"); server.send(status, "application/json; charset=utf-8", body);
}
void sendState(Guard& guard) { JsonDocument result; appendState(result.to<JsonObject>()); sendJson(200, result, guard); }
void sendError(Guard& guard, int status, const String& error) { JsonDocument result; result["error"] = error; sendJson(status, result, guard); }
bool readBody(JsonDocument& value, Guard& guard) {
  if (server.arg("plain").length() > MAX_CONFIG_BYTES || deserializeJson(value, server.arg("plain"))) { sendError(guard, 400, "Requête JSON invalide ou trop volumineuse."); return false; }
  return true;
}
bool pendingIngredientsExist(JsonDocument& next) {
  for (const auto& order : queue) for (JsonObjectConst item : order.recipe["ingredients"].as<JsonArrayConst>()) if (next["liquids"][item["liquid"].as<String>()].isNull()) return false;
  return true;
}
void configureApi() {
  server.on("/api/info", HTTP_GET, [] { Guard guard; JsonDocument result; result["device"] = "code-cocktails-esp32"; result["version"] = 3; result["storage"] = "nvs"; sendJson(200, result, guard); });
  server.on("/api/state", HTTP_GET, [] { Guard guard; sendState(guard); });
  server.on("/api/config", HTTP_GET, [] { Guard guard; sendJson(200, configuration, guard); });
  server.on("/api/config", HTTP_PUT, [] {
    Guard guard; JsonDocument next; const char* reason = nullptr;
    if (!readBody(next, guard)) return;
    if (glass || calibrating || phase != "waiting") { sendError(guard, 409, "Libérez le plateau avant d’enregistrer les réglages."); return; }
    if (!validateConfig(next, reason)) { sendError(guard, 400, reason); return; }
    if (next["revision"] != configuration["revision"]) { sendError(guard, 409, "Les réglages ont été modifiés. Rechargez-les avant d’enregistrer."); return; }
    if (!pendingIngredientsExist(next)) { sendError(guard, 409, "Un ingrédient est encore utilisé par une commande."); return; }
    // Les coefficients se modifient uniquement par le parcours d’étalonnage.
    String currentCal, nextCal; serializeJson(configuration["calibration"], currentCal); serializeJson(next["calibration"], nextCal);
    if (currentCal != nextCal) { sendError(guard, 400, "Utilisez l’étalonnage pour modifier la balance."); return; }
    next["revision"] = configuration["revision"].as<uint32_t>() + 1;
    if (!storageReady || !store.save(next)) { sendError(guard, 500, "Échec de sauvegarde en mémoire persistante. Les anciens réglages sont conservés."); return; }
    configuration = std::move(next); sendJson(200, configuration, guard);
  });
  server.on("/api/orders", HTTP_POST, [] {
    Guard guard; JsonDocument request;
    if (!readBody(request, guard)) return;
    if (!text(request["name"], 24) || !text(request["clientId"], 64) || !text(request["recipeId"], 64)) { sendError(guard, 400, "Commande invalide."); return; }
    String name = request["name"].as<String>(); name.trim();
    if (!name.length() || queue.size() >= 12) { sendError(guard, 409, queue.size() >= 12 ? "La file est pleine." : "Indiquez un prénom."); return; }
    JsonObjectConst recipe;
    for (JsonObjectConst item : configuration["recipes"].as<JsonArrayConst>()) if (item["id"] == request["recipeId"]) { recipe = item; break; }
    if (recipe.isNull() || !recipeAvailable(recipe)) { sendError(guard, 409, "Cette recette n’a pas tous ses ingrédients sur une pompe."); return; }
    queue.emplace_back(); auto& order = queue.back(); order.id = nextOrderId++; order.recipeId = request["recipeId"].as<String>(); order.name = name; order.clientId = request["clientId"].as<String>(); order.recipe.set(recipe);
    JsonDocument result; appendOrder(result["order"].to<JsonObject>(), order); appendState(result["state"].to<JsonObject>()); sendJson(200, result, guard);
  });
  server.on("/api/stop", HTTP_POST, [] { Guard guard; failStation("Arrêt demandé. Retirez et videz le verre avant de réarmer."); sendState(guard); });
  server.on("/api/reset-fault", HTTP_POST, [] {
    Guard guard;
    if (!storageReady) { sendError(guard, 500, "Mémoire persistante indisponible. Vérifiez la station."); return; }
    if (phase != "fault" || emergencyActive() || !sensorReady() || (calibrated() && fabs(grossMass) > 5)) { sendError(guard, 409, "Relâchez l’arrêt d’urgence et videz le plateau avant de réarmer."); return; }
    faultText = ""; phase = calibrating ? "calibrating" : "waiting"; glass = false; netMass = 0; stableSince = 0; sendState(guard);
  });
  server.on("/api/calibration/start", HTTP_POST, [] {
    Guard guard; JsonDocument request; if (!readBody(request, guard)) return;
    if (glass || calibrating || phase != "waiting" || emergencyActive() || !number(request["referenceGrams"], 10, 2000)) { sendError(guard, 409, "Libérez le plateau et choisissez une référence entre 10 et 2 000 g."); return; }
    allOff(); calibrating = true; zeroCaptured = calibrationComplete = false; calibrationReference = request["referenceGrams"].as<double>(); phase = "calibrating"; sendState(guard);
  });
  server.on("/api/calibration/zero", HTTP_POST, [] {
    Guard guard;
    if (!calibrating || phase == "fault" || calibrationComplete || !stableRaw()) { sendError(guard, 409, "Attendez que le plateau vide soit stable."); return; }
    calibrationZero = averageRaw(); zeroCaptured = true; sendState(guard);
  });
  server.on("/api/calibration/reference", HTTP_POST, [] {
    Guard guard; JsonDocument request; if (!readBody(request, guard)) return;
    double delta = averageRaw() - calibrationZero;
    if (!calibrating || phase == "fault" || !zeroCaptured || calibrationComplete || !stableRaw() || fabs(delta) < 10 || !text(request["calibratedAt"], 32)) { sendError(guard, 409, "Posez la référence et attendez la stabilisation."); return; }
    JsonDocument next = configuration;
    next["calibration"]["zeroRaw"] = calibrationZero; next["calibration"]["countsPerGram"] = delta / calibrationReference;
    next["calibration"]["referenceGrams"] = calibrationReference; next["calibration"]["calibratedAt"] = request["calibratedAt"];
    next["revision"] = configuration["revision"].as<uint32_t>() + 1;
    const char* reason = nullptr;
    if (!validateConfig(next, reason) || !storageReady || !store.save(next)) { sendError(guard, 500, "Étalonnage non enregistré. Le réglage précédent est conservé."); return; }
    configuration = std::move(next); calibrationComplete = true; grossMass = rawToGrams(latestRaw);
    JsonDocument result; result["configuration"].set(configuration); appendState(result["state"].to<JsonObject>()); sendJson(200, result, guard);
  });
  server.on("/api/calibration/finish", HTTP_POST, [] {
    Guard guard;
    const bool referenceRemoved = calibrationComplete || calibrated() ? fabs(grossMass) < 5 : !zeroCaptured || fabs(averageRaw() - calibrationZero) < 2000;
    if (!calibrating || phase == "fault" || !sensorReady() || !referenceRemoved) { sendError(guard, 409, "Retirez la masse de référence avant de reprendre le service."); return; }
    allOff(); calibrating = zeroCaptured = calibrationComplete = false; phase = "waiting"; glass = false; netMass = 0; sendState(guard);
  });
}
String contentType(const String& path) {
  if (path.endsWith(".html")) return "text/html; charset=utf-8";
  if (path.endsWith(".js")) return "application/javascript; charset=utf-8";
  if (path.endsWith(".css")) return "text/css; charset=utf-8";
  if (path.endsWith(".svg")) return "image/svg+xml";
  return "application/octet-stream";
}
void handleOther() {
  String uri = server.uri();
  if (server.method() == HTTP_POST && uri.startsWith("/api/orders/") && uri.endsWith("/cancel")) {
    String number = uri.substring(12, uri.length() - 7); uint32_t id = number.toInt();
    Guard guard;
    auto found = std::find_if(queue.begin(), queue.end(), [&](const Order& order) { return order.id == id; });
    if (found == queue.end() || (found == queue.begin() && phase != "waiting" && !calibrating)) { sendError(guard, 409, "Cette commande ne peut plus être annulée."); return; }
    queue.erase(found); JsonDocument result; result["cancelled"] = true; appendState(result["state"].to<JsonObject>()); sendJson(200, result, guard); return;
  }
  if (uri.startsWith("/api/")) { server.send(404, "application/json", "{\"error\":\"Route inconnue.\"}"); return; }
  if (uri == "/") uri = "/index.html";
  if (uri.indexOf("..") >= 0 || !LittleFS.exists(uri)) { server.send(404, "text/plain; charset=utf-8", "Fichier absent. Téléversez le système de fichiers LittleFS."); return; }
  File file = LittleFS.open(uri, "r"); server.sendHeader("Cache-Control", "no-cache"); server.streamFile(file, contentType(uri)); file.close();
}
void setup() {
  Serial.begin(115200);
  for (int i = 0; i < hw::PUMP_SLOTS; i++) {
    digitalWrite(hw::PUMP_IN1[i], LOW); digitalWrite(hw::PUMP_IN2[i], LOW);
    pinMode(hw::PUMP_IN1[i], OUTPUT); pinMode(hw::PUMP_IN2[i], OUTPUT);
    ledcSetup(i * 2, hw::PWM_HZ, 8); ledcAttachPin(hw::PUMP_IN1[i], i * 2); ledcWrite(i * 2, 0);
    ledcSetup(i * 2 + 1, hw::PWM_HZ, 8); ledcAttachPin(hw::PUMP_IN2[i], i * 2 + 1); ledcWrite(i * 2 + 1, 0);
  }
  pinMode(hw::EMERGENCY_PIN, INPUT); // GPIO34 : résistance de rappel EXTERNE de 10 kΩ.
  allOff(); stateMutex = xSemaphoreCreateMutex();
  if (!stateMutex) { Serial.println("Mutex indisponible ; moteurs arrêtés."); while (true) delay(1000); }
  storageReady = store.begin();
  bool restored = storageReady && store.load(configuration);
  const bool needsRecovery = storageReady && !restored && store.hasStoredData();
  if (needsRecovery) storageReady = false;
  if (restored && store.needsMigration()) {
    configuration["revision"] = configuration["revision"].as<uint32_t>() + 1;
    storageReady = store.save(configuration);
  }
  if (!restored) {
    deserializeJson(configuration, DEFAULT_CONFIG);
    configuration["calibration"]["zeroRaw"] = 0; configuration["calibration"]["countsPerGram"] = 1;
    if (storageReady) storageReady = store.save(configuration);
  }
  const char* validationError = nullptr;
  if (!validateConfig(configuration, validationError)) { Serial.println(validationError); while (true) { allOff(); delay(1000); } }
  if (!storageReady) faultText = needsRecovery ? "Réglages mémorisés illisibles. Une restauration est nécessaire." : "Mémoire persistante indisponible. Vérifiez la partition NVS.";
  if (!storageReady) phase = "fault";
  scale.begin(hw::SCALE_DATA, hw::SCALE_CLOCK);
  if (!LittleFS.begin(false)) Serial.println("LittleFS absent. Téléverser les fichiers web ; aucun formatage automatique.");
  xTaskCreatePinnedToCore(controlTask, "dosage", 8192, nullptr, 3, nullptr, 1);
  WiFi.mode(WIFI_AP);
  // SSID ouvert, volontairement sans mot de passe.
  if (!WiFi.softAP(hw::WIFI_SSID, nullptr, 1, false, 4)) { Guard guard; failStation("Point d’accès Wi-Fi indisponible."); }
  Serial.print("Wi-Fi : "); Serial.println(hw::WIFI_SSID); Serial.print("Interface : http://"); Serial.println(WiFi.softAPIP());
  configureApi(); server.onNotFound(handleOther); server.begin();
}
void loop() { server.handleClient(); delay(2); }
