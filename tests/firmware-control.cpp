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

  const uint32_t end = hw::DIRECTION_PAUSE_MS + hw::PUMP_RETURN_MS;
  // Every pump pairing, glass state, and timer boundary: only the requested
  // forward pump can pour, never both directions, unrelated returns continue.
  for (int previous = 1; previous <= hw::PUMP_SLOTS; ++previous)
    for (int next = 1; next <= hw::PUMP_SLOTS; ++next)
      for (bool glass : {false, true})
        for (uint32_t t : {0u, 49u, 50u, 500u, end - 1, end, end + 1}) {
          PumpReturnControl jobs;
          jobs.begin(previous, 0);
          jobs.prepareForward(next, t);
          for (uint32_t dt : {0u, 49u, 50u, 100u}) {
            int forwards = 0;
            for (int p = 1; p <= hw::PUMP_SLOTS; ++p) {
              auto out = jobs.output(p, t + dt, 190, next, 200, glass);
              assert(!(out.in1 && out.in2));
              assert(!out.in1 || (glass && p == next));
              if (p == next && previous != next && glass) assert(out.in1 == 200);
              if (p == next && previous == next && dt < 50) assert(!out.in1);
              if (out.in1) ++forwards;
            }
            assert(forwards <= 1);
          }
        }
  PumpReturnControl returning;
  for (int p = 1; p <= hw::PUMP_SLOTS; ++p) returning.begin(p, 0);
  for (int p = 1; p <= hw::PUMP_SLOTS; ++p) {
    assert(!returning.output(p, 49, 190, 0, 0, false).in2);
    assert(returning.output(p, 50, 190, 0, 0, false).in2 == 190);
    assert(returning.remaining(p, end - 1) == 1);
    assert(!returning.output(p, end, 190, 0, 0, false).in2);
    returning.prepareForward(p, end + 10);
    assert(!returning.output(p, end + 49, 190, p, 200, true).in1);
    assert(returning.output(p, end + 50, 190, p, 200, true).in1);
  }
  returning.begin(1, UINT32_MAX - 20);
  assert(returning.output(1, 30, 190, 0, 0, false).in2);
  returning.prepareForward(1, 31);
  assert(!returning.output(1, 80, 190, 1, 200, true).in1);
  assert(returning.output(1, 81, 190, 1, 200, true).in1);
  returning.cancel();
  assert(!returning.busy(82));
  for (int p = 1; p <= hw::PUMP_SLOTS; ++p) assert(!returning.output(p, 82, 190, 0, 0, false).in2);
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

  // Closed-loop physical model (200 ml/min, scale sampled at 10 Hz).
  // Sweep faults through pours, verification, ready, glass changes and returns.
  for (int failure = -1; failure < 3; ++failure) {
    for (uint32_t inject = 0; inject <= (failure < 0 ? 0u : 12000u); inject += 37) {
      PumpReturnControl jobs;
      DoseControl dosing;
      uint32_t lastSample = 0, replaceAt = 0;
      float physicalMass = 60, measuredMass = 60, startMass = 60;
      int ingredient = 0, drinks = 0;
      bool ready = false, fault = false, injected = false;
      dosing.begin(2, 0, 255, 200, 15000);
      for (uint32_t now = 0; now <= 20000; now += 10) {
        if (failure >= 0 && now >= inject) {
          injected = true;
          if (failure == 0) { physicalMass = 0; }
        }
        if (now % 100 == 0 && !(injected && failure == 1)) {
          measuredMass = physicalMass; lastSample = now;
        }
        const bool emergency = injected && failure == 2;
        if (emergency || (jobs.busy(now) && now - lastSample > 500)) fault = true;
        int forward = 0;
        uint8_t pwm = 0;
        if (!fault && drinks < 2 && !ready) {
          const auto decision = dosing.update(measuredMass - startMass, now, now - lastSample, measuredMass >= 52, emergency);
          if (decision.fault) fault = true;
          else if (decision.done) {
            jobs.begin(ingredient + 1, now);
            ++ingredient;
            if (ingredient == 2) { ready = true; replaceAt = now + 1000; }
            else {
              startMass = measuredMass; jobs.prepareForward(ingredient + 1, now);
              dosing.begin(2, now, 255, 200, 15000);
            }
          } else { forward = ingredient + 1; pwm = decision.pwm; }
        }
        if (fault) { jobs.cancel(); forward = 0; pwm = 0; }
        for (int p = 1; p <= hw::PUMP_SLOTS; ++p) {
          auto out = jobs.output(p, now, 255, forward, pwm, measuredMass >= 52 && !fault);
          assert(!(out.in1 && out.in2));
          assert(!out.in1 || (measuredMass >= 52 && !fault && !ready && drinks < 2));
          if (injected && failure == 0 && now >= inject + 100) assert(!out.in1);
          if (injected && failure == 1 && now >= inject + 510) assert(!out.in1 && !out.in2);
          if (out.in1) physicalMass += (200.0f / 60) * (out.in1 / 255.0f) * .01f;
          if (fault) assert(!out.in1 && !out.in2);
        }
        if (ready && drinks < 2 && !injected) {
          physicalMass = 0;
          if (now >= replaceAt) {
            ++drinks;
            if (drinks < 2) {
              assert(jobs.busy(now)); // No full ten-second gap between drinks.
              physicalMass = measuredMass = startMass = 60;
              ingredient = 0; ready = false;
              jobs.prepareForward(1, now);
              dosing.begin(2, now, 255, 200, 15000);
            }
          }
        }
      }
      if (failure == -1) assert(drinks == 2 && !fault);
    }
  }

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
