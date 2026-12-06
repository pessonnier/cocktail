// Cible de préparation ESP32-S3 : aucun GPIO de pompe ou de balance configuré.
#include <Arduino.h>
#include <ArduinoJson.h>
#include <LittleFS.h>
#include <Preferences.h>
#include <WebServer.h>
#include <WiFi.h>

#include "Hx711Reader.hpp"

#if !CONFIG_IDF_TARGET_ESP32S3
#error "Cette cible de préparation nécessite un ESP32-S3."
#endif

void setup() {
  Serial.begin(115200);
  WiFi.mode(WIFI_OFF);
  JsonDocument info;
  info["target"] = "esp32s3";
  info["status"] = "preparation";
  serializeJson(info, Serial);
  Serial.println("\nProfil ESP32-S3 prêt ; brochage des pompes non configuré.");
}

void loop() {
  delay(1000);
}
