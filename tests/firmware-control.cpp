#include <cassert>
#include <cmath>
#include <cstring>
#include <vector>
#include <iostream>
#include "DoseControl.hpp"
#include "StorageEnvelope.hpp"
#include "HardwarePins.hpp"
#include "PumpReturnControl.hpp"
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

  PumpReturnControl returning;
  returning.begin(0, 200);
  assert(!returning.update(200, 0, 0, true, false).reverse);
  assert(!returning.update(200, hw::DIRECTION_PAUSE_MS - 1, 0, true, false).reverse);
  assert(returning.update(200, hw::DIRECTION_PAUSE_MS, 0, true, false).reverse);
  assert(returning.update(200, 7000, 0, true, false).reverse); // Aucun gain de masse attendu au retour.
  const uint32_t end = hw::DIRECTION_PAUSE_MS + hw::PUMP_RETURN_MS;
  assert(returning.update(200, end - 1, 0, true, false).reverse);
  assert(returning.remaining(end - 1) == 1);
  auto done = returning.update(200, end, 0, true, false);
  assert(done.done && !done.reverse && !done.fault);
  assert(!returning.update(200, end + 1, 0, true, false).reverse);
  for (int fault = 0; fault < 5; fault++) {
    returning.begin(0, 200);
    auto stopped = returning.update(fault == 3 ? 191 : fault == 4 ? NAN : 200, 500, fault == 1 ? 501 : 0, fault != 2, fault == 0);
    assert(stopped.fault && !stopped.reverse && !stopped.done);
    assert(returning.remaining(501) == 0);
    assert(!returning.update(200, 502, 0, true, false).reverse); // Pas de reprise automatique.
  }
  returning.begin(UINT32_MAX - 20, 200);
  assert(returning.update(200, 30, 0, true, false).reverse);
  assert(returning.update(200, static_cast<uint32_t>(UINT32_MAX - 20 + end), 0, true, false).done);
  returning.begin(0, 200); returning.cancel();
  assert(!returning.update(200, 100, 0, true, false).reverse);
  for (bool reverse : {false, true}) for (int slot = 1; slot <= hw::PUMP_SLOTS; slot++) {
    auto duty = pumpDuty(slot, 3, 190, reverse);
    assert(!(duty.in1 && duty.in2));
    assert(duty.in1 == (slot == 3 && !reverse ? 190 : 0));
    assert(duty.in2 == (slot == 3 && reverse ? 190 : 0));
  }
  assert(hw::PUMP_SLOTS * 2 <= 16); // Canaux LEDC de la cible WROOM-32.

  // Une ligne vidée par le retour doit pouvoir se remplir avant les premières gouttes.
  control.begin(180, 0, 255, 200, hw::PUMP_RETURN_MS + 5000);
  assert(control.priming());
  assert(!control.update(0, 11000, 0, true, false).fault);
  assert(control.update(0, 15001, 0, true, false).fault);
  control.begin(180, 0, 255, 200, hw::PUMP_RETURN_MS + 5000);
  assert(!control.update(1.1f, 11000, 0, true, false).fault);
  assert(!control.priming());
  assert(control.update(1.1f, 16001, 0, true, false).fault); // Le délai normal de 5 s reprend.
  control.begin(1, 0, 255, 200, hw::PUMP_RETURN_MS + 5000);
  assert(control.update(0, 11000, 0, true, false).pwm == 255); // Pleine puissance réglée pour amorcer, même petite dose.
  assert(!control.update(.7f, 11050, 0, true, false).fault);
  assert(control.update(.7f, 12050, 0, true, false).done);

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
  std::cout << "PASS: dosage, retour inverse 10 s, pause de direction, arrêts, watchdog balance, perte de verre, CRC NVS et broches.\n";
}
