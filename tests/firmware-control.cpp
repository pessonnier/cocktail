#include <cassert>
#include <cmath>
#include <cstring>
#include <vector>
#include <iostream>
#include "DoseControl.hpp"
#include "StorageEnvelope.hpp"
#include "HardwarePins.hpp"
using namespace cocktail;
int main() {
  DoseControl control;
  control.begin(180, 0, 255, 200);
  float physical = 0, measured = 0;
  bool completed = false;
  uint32_t lastMeasurement = 0, elapsed = 0;
  for (uint32_t now = 10; now < 180000; now += 10) {
    if (now % 100 == 0) { measured = physical; lastMeasurement = now; }
    auto result = control.update(measured, now, now - lastMeasurement, true, false);
    assert(!result.fault);
    physical += 200.0f / 60 * (result.pwm / 255.0f) * .01f;
    if (result.done) { completed = true; elapsed = now; break; }
  }
  assert(completed && physical >= 179.5f && physical <= 180.5f);
  assert(elapsed > 54000); // Débit 200 ml/min environ, pas une simulation accélérée.
  control.begin(180, 0, 255, 200);
  assert(control.update(10, 1000, 0, true, true).pwm == 0);
  assert(control.update(10, 1000, 501, true, false).fault);
  assert(control.update(10, 1000, 0, false, false).fault);
  assert(control.update(NAN, 1000, 0, true, false).fault);
  assert(control.update(184, 1000, 0, true, false).fault);
  control.begin(180, 0, 255, 200);
  assert(control.update(20, 1000, 0, true, false).pwm > 0);
  assert(control.update(10, 1100, 0, true, false).fault); // Verre soulevé.
  control.begin(180, 0, 255, 200);
  assert(control.update(0, 5001, 0, true, false).fault); // Réservoir vide ou moteur bloqué.
  control.begin(180, 0, 255, 200);
  assert(control.update(100, 180001, 0, true, false).fault);
  control.begin(180, UINT32_MAX - 1000, 255, 200);
  assert(!control.update(1, 50, 0, true, false).fault); // Débordement millis().

  const char* reference = "123456789";
  assert(crc32(reinterpret_cast<const uint8_t*>(reference), 9) == 0xCBF43926);
  std::vector<uint8_t> data(sizeof(StorageHeader) + 9);
  StorageHeader header{STORAGE_MAGIC, 7, 9, crc32(reinterpret_cast<const uint8_t*>(reference), 9)};
  memcpy(data.data(), &header, sizeof header); memcpy(data.data() + sizeof header, reference, 9);
  assert(validEnvelope(data.data(), data.size()));
  assert(!validEnvelope(data.data(), data.size() - 1));
  data.back() ^= 1;
  assert(!validEnvelope(data.data(), data.size()));
  bool used[40] = {};
  for (auto pin : hw::PUMP_IN1) { assert(pin < 34 && !used[pin]); used[pin] = true; }
  for (auto pin : hw::PUMP_IN2) { assert(pin < 34 && !used[pin]); used[pin] = true; }
  for (auto pin : {hw::SCALE_CLOCK, hw::SCALE_DATA, hw::EMERGENCY_PIN}) { assert(pin < 40 && !used[pin]); used[pin] = true; }
  for (int pin : {0, 2, 5, 6, 7, 8, 9, 10, 11, 12, 15}) assert(!used[pin]);
  std::cout << "PASS: dosage 200 ml/min, arrêts, watchdog balance, dépassement, perte de verre, CRC NVS, broches.\n";
}
