#include <cassert>
#include <deque>
#include <iostream>

#include "StationControl.hpp"

using namespace cocktail;

namespace {
RecipePlan recipe(std::initializer_list<int> pumps, bool returnToBottle = true) {
  RecipePlan plan;
  for (int pump : pumps) {
    plan.ingredients[plan.count++] = {pump, 2, 255, 200, returnToBottle};
  }
  return plan;
}
void stopped(const PumpOutputs& outputs) {
  for (const auto& out : outputs) {
    assert(!out.in1 && !out.in2);
  }
}
void noPour(const PumpOutputs& outputs) {
  for (const auto& out : outputs) {
    assert(!out.in1);
  }
}

// Ce banc fournit les observations et la file, comme l'adaptateur ESP32.
// Il ne reproduit aucune transition interne du contrôleur.
struct Bench {
  StationControl station;
  ScaleObservation scale{0, 0, 0, 0, true, true, true, false};
  std::deque<RecipePlan> orders;
  StationControl::TickResult result;

  const PumpOutputs& tick(uint32_t elapsed = 10) {
    scale.now += elapsed;
    scale.stableMass = scale.grossMass;
    result = station.update(scale, orders.empty() ? nullptr : &orders.front());
    if (result.collected || result.interruptedMass) {
      orders.pop_front();
    }
    return result.outputs;
  }
  void place() {
    scale.grossMass = 60;
    tick();
    assert(station.phase() == ServicePhase::Stabilizing);
    noPour(tick(limits::GLASS_DETECTION_MS));
    assert(station.phase() == ServicePhase::Filling);
    assert(station.tareCaptured() && station.glassTare() == 60);
  }
  void completeDose() {
    scale.grossMass += 2;
    noPour(tick());
    assert(station.phase() == ServicePhase::Settling);
    noPour(tick(limits::DOSE_SETTLE_MS - 1));
    noPour(tick(1));
  }
};

void testGlassDetectionAndTare() {
  StationControl station;
  ScaleObservation scale{0, 0, 20, 20, true, true, true, false};
  auto observe = [&](uint32_t now, const RecipePlan* plan = nullptr) {
    scale.now = now;
    return station.update(scale, plan).outputs;
  };
  auto plan = recipe({1, 2}, false);

  stopped(observe(0, &plan));
  stopped(observe(1500, &plan));
  assert(!station.glass() && !station.tareCaptured());
  assert(!station.canConfigure());  // Le plateau est chargé, même sans verre reconnu.

  scale.grossMass = scale.stableMass = 21;
  stopped(observe(1600, &plan));
  stopped(observe(2599, &plan));
  assert(!station.glass());
  scale.grossMass = 20;
  stopped(observe(2600, &plan));
  scale.grossMass = 31.7f;
  scale.stableMass = 31;
  stopped(observe(2700));
  scale.sensorAge = 100;
  stopped(observe(3700));  // L'échantillon date de 3600, donc seulement 900 ms.
  assert(!station.glass());
  scale.sensorAge = 0;
  stopped(observe(3700));  // Verre reconnu même sans commande.
  assert(station.glass() && station.tareCaptured() && station.glassTare() == 31);
  assert(station.phase() == ServicePhase::Waiting && !station.canConfigure());
  assert(StationControl{}.netMass(31) == 31 && station.netMass(31) == 0);

  stopped(observe(3710, &plan));
  assert(observe(3720, &plan)[0].in1);
  scale.grossMass = 33;
  stopped(observe(3730, &plan));  // 2 g depuis la tare de 31 g, pas depuis 31,7 g.
  assert(station.phase() == ServicePhase::Settling && station.netMass(33) == 2);
  scale.stable = false;
  stopped(observe(4730, &plan));
  assert(station.phase() == ServicePhase::Settling && station.ingredientIndex() == 0);
  scale.stable = true;
  scale.grossMass = 33.15f;
  scale.stableMass = 33;
  stopped(observe(4740, &plan));
  assert(observe(4750, &plan)[1].in1);  // La seconde dose part de la moyenne stable de 33 g.
  scale.grossMass = 34.85f;
  stopped(observe(4760, &plan));
  assert(station.phase() == ServicePhase::Settling);
  scale.grossMass = 35;
  scale.stableMass = 35;
  stopped(observe(5760, &plan));
  assert(station.phase() == ServicePhase::Ready && station.netMass(35) == 4);
  scale.grossMass = 0;
  stopped(observe(5770, &plan));
  assert(!station.glass() && !station.tareCaptured());
}

void testGlassAndQueueLifecycle() {
  Bench bench;
  bench.orders = {recipe({1, 2}), recipe({3})};
  assert(!bench.station.tareCaptured());
  for (int i = 0; i < 100; ++i) {
    stopped(bench.tick());
  }
  bench.scale.calibrated = false;
  bench.scale.grossMass = 60;
  stopped(bench.tick(2000));
  assert(bench.station.phase() == ServicePhase::Waiting);
  bench.scale.calibrated = true;
  bench.scale.stable = false;
  stopped(bench.tick(2000));
  assert(bench.station.phase() == ServicePhase::Stabilizing);
  assert(!bench.station.glass());
  bench.scale.grossMass = 0;
  stopped(bench.tick());
  bench.scale.stable = true;
  bench.place();
  assert(bench.tick()[0].in1);
  bench.completeDose();
  assert(bench.station.ingredientIndex() == 1);
  assert(bench.station.returnRemaining(1, bench.scale.now) == 10000);
  assert(bench.tick()[1].in1);  // Pas d'attente de retour pour une autre pompe.
  const auto& overlap = bench.tick(40);
  assert(overlap[0].in2 && overlap[1].in1);
  bench.completeDose();
  assert(bench.station.phase() == ServicePhase::Ready);
  assert(bench.station.returnRemaining(2, bench.scale.now) == 10000);

  // Le verre servi reste sur place : aucun second service ne doit commencer.
  noPour(bench.tick(3000));
  assert(bench.station.served() == 0 && bench.orders.size() == 2);
  bench.scale.grossMass = 0;
  noPour(bench.tick());
  assert(bench.result.collected && bench.station.served() == 1 && bench.orders.size() == 1);
  assert(!bench.station.tareCaptured());
  assert(!bench.station.canConfigure());
  bench.place();
  const auto& next = bench.tick();
  assert(next[2].in1 && next[1].in2);  // Nouvelle boisson pendant le retour précédent.
}

void testEveryPumpPair() {
  for (int first = 1; first <= hw::PUMP_SLOTS; ++first) {
    for (int next = 1; next <= hw::PUMP_SLOTS; ++next) {
      Bench bench;
      bench.orders = {recipe({first}), recipe({next})};
      bench.place();
      bench.completeDose();
      bench.scale.grossMass = 0;
      noPour(bench.tick());
      bench.place();
      if (first == next) {
        noPour(bench.tick(hw::DIRECTION_PAUSE_MS - 1));
        assert(bench.tick(1)[next - 1].in1);
        assert(!bench.result.outputs[next - 1].in2);
      } else {
        const auto& outputs = bench.tick();
        assert(outputs[first - 1].in2 && outputs[next - 1].in1);
      }
    }
  }
}

void testManualTakeover() {
  Bench bench;
  bench.orders = {recipe({1, 2, 3}, false), recipe({4}, false)};
  bench.place();
  bench.completeDose();
  assert(bench.tick()[1].in1);
  bench.scale.grossMass = 63;
  bench.tick();
  bench.scale.emergency = true;
  assert(!bench.station.takeOver(bench.scale));
  bench.scale.emergency = false;
  assert(bench.station.takeOver(bench.scale));
  stopped(bench.tick(limits::DOSE_SETTLE_MS));
  assert(bench.result.dose && bench.result.dose->pump == 2 && bench.result.dose->measured == 1);
  assert(bench.station.phase() == ServicePhase::Ready);
  assert(bench.station.glassTare() == 60 && bench.orders.size() == 2);
  stopped(bench.tick());
  assert(bench.station.startManual(bench.scale, recipe({3}, false)));
  assert(bench.tick()[2].in1);

  Bench noFlow;
  noFlow.orders = {recipe({1, 2}, false)};
  noFlow.place();
  stopped(noFlow.tick(limits::NO_PROGRESS_MS + 1));
  assert(noFlow.station.canResume(noFlow.scale));
  assert(noFlow.station.takeOver(noFlow.scale));
  stopped(noFlow.tick(limits::DOSE_SETTLE_MS));
  assert(noFlow.station.phase() == ServicePhase::Ready);
}

void testResumeAndManualDoses() {
  Bench bench;
  bench.orders = {recipe({1, 2}, false)};
  bench.place();
  assert(bench.tick(limits::NO_PROGRESS_MS)[0].in1);
  stopped(bench.tick(1));
  assert(bench.station.phase() == ServicePhase::Fault && bench.station.canResume(bench.scale));
  bench.scale.stable = false;
  assert(!bench.station.resume(bench.scale));
  bench.scale.stable = true;
  assert(bench.station.resume(bench.scale));
  assert(bench.station.glassTare() == 60);
  bench.scale.grossMass = 65;
  stopped(bench.tick());
  stopped(bench.tick(limits::DOSE_SETTLE_MS));
  assert(bench.result.dose && bench.result.dose->measured == 5 && bench.result.dose->target == 2);
  assert(bench.station.ingredientIndex() == 1 && bench.tick()[1].in1);
  bench.scale.grossMass = 10;
  stopped(bench.tick());
  assert(!bench.station.resume(bench.scale));
  bench.scale.grossMass = 0;
  assert(bench.station.resetFault(bench.scale));
  bench.place();
  assert(bench.station.ingredientIndex() == 0);

  Bench replaced;
  replaced.orders = {recipe({1}, false)};
  replaced.place();
  stopped(replaced.tick(limits::NO_PROGRESS_MS + 1));
  assert(replaced.station.canResume(replaced.scale));
  replaced.scale.grossMass = 0;
  stopped(replaced.tick());
  replaced.scale.grossMass = 60;
  stopped(replaced.tick());
  assert(!replaced.station.resume(replaced.scale));

  Bench manual;
  const auto plan = recipe({3}, false);
  assert(!manual.station.startManual(manual.scale, plan));
  manual.scale.grossMass = 55;
  stopped(manual.tick());
  stopped(manual.tick(limits::GLASS_DETECTION_MS));
  assert(manual.station.startManual(manual.scale, plan));
  assert(!manual.station.canStoreManualRecipe());
  manual.orders = {plan};
  assert(manual.tick()[2].in1);
  manual.scale.grossMass = 56;
  assert(manual.station.finishManual(manual.scale.now));
  assert(!manual.station.canStoreManualRecipe());
  stopped(manual.tick(limits::DOSE_SETTLE_MS));
  assert(manual.result.dose && manual.result.dose->measured == 1);
  assert(manual.station.canStoreManualRecipe());
  assert(manual.station.startManual(manual.scale, plan));
  assert(manual.station.ingredientMass(56) == 0 && manual.station.glassTare() == 55);
  assert(manual.tick()[2].in1);
  manual.completeDose();
  assert(manual.result.dose && manual.result.dose->measured == 2);
  assert(manual.station.netMass(manual.scale.grossMass) == 3);

  const auto withReturn = recipe({3});
  assert(manual.station.startManual(manual.scale, withReturn));
  manual.orders = {withReturn};
  manual.completeDose();
  assert(!manual.station.canStoreManualRecipe());
  stopped(manual.tick(hw::DIRECTION_PAUSE_MS + hw::PUMP_RETURN_MS));
  assert(manual.station.canStoreManualRecipe());
}

void testWithdrawalAdvancesQueue() {
  for (const bool settling : {false, true}) {
    Bench bench;
    bench.orders = {recipe({1}, false), recipe({3}, false)};
    bench.place();
    bench.scale.grossMass = 60 + (settling ? 2 : 1);
    bench.tick();
    assert(bench.station.phase() == (settling ? ServicePhase::Settling : ServicePhase::Filling));
    bench.scale.grossMass = 0;
    stopped(bench.tick());
    assert(!bench.result.interruptedMass && bench.orders.size() == 2);
    bench.scale.sensorAge = limits::GLASS_REMOVAL_MS - 1;
    stopped(bench.tick(limits::GLASS_REMOVAL_MS - 1));
    assert(!bench.result.interruptedMass);  // Toujours l'échantillon initial.
    bench.scale.sensorAge = 0;
    stopped(bench.tick(1));
    assert(bench.result.interruptedMass == (settling ? 2 : 1));
    assert(bench.orders.size() == 1 && bench.station.served() == 0);
    assert(bench.station.phase() == ServicePhase::Waiting && !bench.station.tareCaptured());
    stopped(bench.tick());
    bench.place();
    assert(bench.tick()[2].in1);
  }

  Bench moved;
  moved.orders = {recipe({1})};
  moved.place();
  moved.scale.grossMass = 0;
  stopped(moved.tick());
  moved.scale.grossMass = 60;
  stopped(moved.tick());
  assert(moved.station.phase() == ServicePhase::Fault && moved.orders.size() == 1);
  assert(!moved.station.resume(moved.scale));
}

void testSixParallelReturns() {
  Bench bench;
  bench.orders = {recipe({1, 2, 3, 4, 5, 6}), recipe({1})};
  bench.place();
  for (int pump = 1; pump <= hw::PUMP_SLOTS; ++pump) {
    assert(bench.tick()[pump - 1].in1);
    bench.completeDose();
  }
  assert(bench.station.phase() == ServicePhase::Ready);
  bench.scale.grossMass = 0;
  noPour(bench.tick(50));
  assert(bench.station.served() == 1);
  for (const auto& out : bench.result.outputs) {
    assert(out.in2);
  }
  bench.scale.emergency = true;
  stopped(bench.tick());
  assert(bench.station.phase() == ServicePhase::Fault);
  for (int pump = 1; pump <= hw::PUMP_SLOTS; ++pump) {
    assert(!bench.station.returnRemaining(pump, bench.scale.now));
  }
}

void testSettingsFaultAndReboot() {
  Bench bench;
  bench.orders = {recipe({1}), recipe({2})};
  bench.place();
  bench.completeDose();
  bench.scale.grossMass = 0;
  bench.tick();
  bench.orders.pop_back();  // Annuler la commande suivante n'annule pas les retours.
  assert(bench.tick(50)[0].in2);
  bench.scale.now += 20000;  // Le serveur peut s'exécuter juste avant la tâche moteur.
  assert(bench.station.returnRemaining(1, bench.scale.now) == 0);
  assert(!bench.station.canConfigure());
  stopped(bench.tick());
  assert(bench.station.canConfigure());
  assert(bench.station.startCalibration(bench.scale));
  bench.orders.push_back(recipe({2}));
  bench.scale.grossMass = 200;
  stopped(bench.tick(2000));
  assert(bench.station.phase() == ServicePhase::Calibrating);
  bench.station.fail("Arrêt demandé");
  stopped(bench.tick());
  assert(!bench.station.resetFault(bench.scale));
  bench.scale.grossMass = 0;
  assert(bench.station.phase() == ServicePhase::Calibrating);
  assert(bench.station.finishCalibration());
  assert(bench.station.phase() == ServicePhase::Fault);
  assert(bench.station.resetFault(bench.scale));
  stopped(bench.tick(2000));
  assert(bench.station.phase() == ServicePhase::Waiting);

  bench.place();
  bench.scale.grossMass = 10;
  stopped(bench.tick());
  assert(bench.station.phase() == ServicePhase::Fault);
  stopped(bench.tick(20000));
  assert(bench.station.served() == 1);  // L'interruption ne valide pas la nouvelle commande.
  StationControl rebooted;
  assert(rebooted.canConfigure() && rebooted.served() == 0);
  stopped(rebooted.update(bench.scale, nullptr).outputs);

  Bench rollover;
  rollover.orders.push_back(recipe({1}));
  rollover.scale.now = UINT32_MAX - 500;
  rollover.place();
  assert(rollover.tick()[0].in1);
}

void testCancelCalibrationWithoutScale() {
  Bench bench;
  assert(bench.station.startCalibration(bench.scale));
  bench.orders = {recipe({1})};
  bench.scale.sensorReady = false;
  stopped(bench.tick());
  assert(bench.station.finishCalibration(false));
  assert(!bench.station.calibrating() && bench.station.phase() == ServicePhase::Fault);
  assert(!bench.station.resetFault(bench.scale));
  bench.scale.sensorReady = true;
  bench.scale.grossMass = 60;
  stopped(bench.tick(2000));
  assert(!bench.station.resetFault(bench.scale));
  bench.scale.grossMass = 0;
  assert(bench.station.resetFault(bench.scale));
  assert(bench.station.startCalibration(bench.scale));
  bench.station.fail("Arrêt d’urgence");
  assert(bench.station.finishCalibration(true));
  assert(!bench.station.calibrating() && bench.station.phase() == ServicePhase::Fault);
  assert(bench.station.resetFault(bench.scale));
  assert(bench.station.startCalibration(bench.scale));
  assert(bench.station.finishCalibration(true));
  assert(bench.station.phase() == ServicePhase::Waiting);
  stopped(bench.tick());
  bench.place();
  assert(bench.tick()[0].in1);
  bench.scale.emergency = true;
  assert(bench.station.startCalibration(bench.scale));
  stopped(bench.tick());
  assert(bench.station.phase() == ServicePhase::Calibrating);
  assert(bench.station.finishCalibration(false));
  assert(bench.station.phase() == ServicePhase::Fault && !bench.station.calibrating());
  assert(bench.orders.size() == 1 && !bench.station.canResume(bench.scale));
}

void testCancellationReturn() {
  const std::array<uint8_t, hw::PUMP_SLOTS> pwm{180, 0, 200, 80, 175, 255};
  Bench bench;
  bench.orders = {recipe({1}, false)};
  bench.station.beginCancellationReturn(bench.scale, pwm);
  assert(bench.station.phase() == ServicePhase::Returning);
  assert(!bench.station.canConfigure() && !bench.station.canStoreManualRecipe());
  bench.scale.grossMass = 60;
  stopped(bench.tick(hw::DIRECTION_PAUSE_MS - 1));
  const auto& returning = bench.tick(1);
  for (size_t pump = 0; pump < pwm.size(); ++pump) {
    assert(!returning[pump].in1 && returning[pump].in2 == pwm[pump]);
  }
  assert(!bench.station.tareCaptured());
  noPour(bench.tick(hw::PUMP_RETURN_MS - 1));
  assert(bench.station.phase() == ServicePhase::Returning);
  stopped(bench.tick(1));
  assert(bench.station.phase() == ServicePhase::Waiting);
  stopped(bench.tick());
  noPour(bench.tick(limits::GLASS_DETECTION_MS));
  assert(bench.station.phase() == ServicePhase::Filling && bench.station.priming());
  assert(bench.tick(limits::NO_PROGRESS_MS + 1)[0].in1);
  assert(bench.station.served() == 0);

  for (bool emergency : {false, true}) {
    Bench fault;
    fault.station.beginCancellationReturn(fault.scale, pwm);
    assert(fault.tick(hw::DIRECTION_PAUSE_MS)[0].in2);
    fault.scale.emergency = emergency;
    fault.scale.sensorReady = emergency;
    stopped(fault.tick());
    assert(fault.station.phase() == ServicePhase::Fault);
    fault.scale.emergency = false;
    fault.scale.sensorReady = true;
    assert(fault.station.resetFault(fault.scale));
    stopped(fault.tick());
  }
  Bench unavailable;
  unavailable.scale.sensorReady = false;
  unavailable.station.beginCancellationReturn(unavailable.scale, pwm);
  assert(unavailable.station.phase() == ServicePhase::Waiting);
  stopped(unavailable.tick(hw::DIRECTION_PAUSE_MS));
}

void testMotorPulse() {
  Bench bench;
  assert(!bench.station.startMotorTest(bench.scale, 0, 120, false));
  assert(!bench.station.startMotorTest(bench.scale, 1, 0, false));
  bench.scale.grossMass = 55;
  assert(!bench.station.startMotorTest(bench.scale, 1, 120, false));
  bench.scale.grossMass = 0;
  assert(bench.station.startMotorTest(bench.scale, 6, 40, false));
  assert(!bench.station.canConfigure() && !bench.station.canStoreManualRecipe());
  assert(!bench.station.startMotorTest(bench.scale, 1, 100, true));
  stopped(bench.tick(hw::DIRECTION_PAUSE_MS - 1));
  const auto& forward = bench.tick(1);
  assert(forward[5].in1 == 40 && !forward[5].in2);
  for (size_t pump = 0; pump < forward.size() - 1; ++pump) {
    assert(!forward[pump].in1 && !forward[pump].in2);
  }
  assert(bench.station.stopMotorTest());
  assert(bench.station.startMotorTest(bench.scale, 6, 255, true));
  stopped(bench.tick(hw::DIRECTION_PAUSE_MS - 1));
  assert(bench.tick(1)[5].in2 == 255);
  assert(bench.tick(limits::MOTOR_TEST_MS - 1)[5].in2 == 255);
  stopped(bench.tick(1));
  assert(bench.station.phase() == ServicePhase::Waiting && !bench.station.motorTest());
  stopped(bench.tick());
  assert(bench.station.served() == 0);

  for (const int incident : {0, 1, 2, 3}) {
    Bench interrupted;
    assert(interrupted.station.startMotorTest(interrupted.scale, 2, 140, true));
    assert(interrupted.tick(hw::DIRECTION_PAUSE_MS)[1].in2 == 140);
    if (incident == 0) {
      interrupted.scale.emergency = true;
    } else if (incident == 1) {
      interrupted.scale.sensorReady = false;
    } else if (incident == 2) {
      interrupted.scale.grossMass = 50;
    } else {
      interrupted.orders = {recipe({2})};
    }
    stopped(interrupted.tick());
    assert(interrupted.station.phase() == ServicePhase::Fault);
    assert(!interrupted.station.motorTest());
  }

  Bench uncalibrated;
  uncalibrated.scale.calibrated = false;
  uncalibrated.scale.sensorReady = false;
  uncalibrated.scale.now = UINT32_MAX - 10;
  assert(uncalibrated.station.startMotorTest(uncalibrated.scale, 1, 130, false));
  assert(uncalibrated.tick(hw::DIRECTION_PAUSE_MS)[0].in1 == 130);
  assert(uncalibrated.station.startCalibration(uncalibrated.scale));
  stopped(uncalibrated.tick());
  assert(!uncalibrated.station.motorTest());
}

void testInvalidInputs() {
  for (int invalid = 0; invalid < 7; ++invalid) {
    Bench bench;
    auto plan = recipe({1});
    switch (invalid) {
      case 0:
        plan.count = 0;
        break;
      case 1:
        plan.count = limits::MAX_INGREDIENTS + 1;
        break;
      case 2:
        plan.ingredients[0].pump = 7;
        break;
      case 3:
        plan.ingredients[0].grams = NAN;
        break;
      case 4:
        plan.ingredients[0].flowMlMin = 0;
        break;
      case 5:
        plan.ingredients[0].pwm = 0;
        break;
      case 6:
        plan.ingredients[0].grams = 501;
        break;
    }
    bench.orders.push_back(plan);
    bench.scale.grossMass = 60;
    stopped(bench.tick());
    stopped(bench.tick(2000));
    assert(bench.station.phase() == ServicePhase::Waiting);
  }
  Bench missing;
  missing.orders.push_back(recipe({1}));
  missing.place();
  missing.orders.clear();
  stopped(missing.tick());
  assert(missing.station.phase() == ServicePhase::Fault);
}

// Modèle hydraulique : 200 ml/min, échantillonnage HX711 à 10 Hz, historique
// de 16 mesures pour la stabilité. Seul StationControl décide du séquencement.
void simulatePhysicalService(int failure, uint32_t injectAt) {
  StationControl station;
  std::deque<RecipePlan> orders{recipe({1, 2}), recipe({1, 3})};
  ScaleObservation scale{0, 0, 60, 60, true, true, true, false};
  std::array<float, 16> samples;
  samples.fill(60);
  size_t cursor = 0;
  float physicalMass = 60;
  bool faultLatched = false;
  bool secondStarted = false;
  uint32_t newGlassAt = UINT32_MAX;
  uint32_t lastSampleAt = 0;
  for (uint32_t now = 0; now <= 24000; now += 10) {
    const bool injected = failure >= 0 && now >= injectAt;
    if (now == newGlassAt && !injected) {
      physicalMass = 60;
    }
    if (injected && failure == 0) {
      physicalMass = 0;
    }
    if (now % 100 == 0 && !(injected && failure == 1)) {
      scale.grossMass = physicalMass;
      lastSampleAt = now;
      samples[cursor++ % samples.size()] = physicalMass;
    }
    const auto range = std::minmax_element(samples.begin(), samples.end());
    scale.stable = *range.second - *range.first < scale.tolerance;
    float average = 0;
    for (float mass : samples) {
      average += mass;
    }
    scale.stableMass = average / samples.size();
    scale.now = now;
    scale.sensorAge = now - lastSampleAt;
    scale.sensorReady = scale.sensorAge <= limits::SENSOR_TIMEOUT_MS;
    scale.emergency = injected && failure == 2;
    const auto previous = station.phase();
    const auto result = station.update(scale, orders.empty() ? nullptr : &orders.front());
    if (station.phase() == ServicePhase::Fault) {
      faultLatched = true;
    }
    if (faultLatched) {
      assert(station.phase() == ServicePhase::Fault);
      stopped(result.outputs);
    }
    int forwardCount = 0;
    for (const auto& out : result.outputs) {
      assert(!(out.in1 && out.in2));
      if (out.in1) {
        ++forwardCount;
        assert(scale.usable() && scale.grossMass > limits::MIN_GLASS_G && !scale.emergency);
        physicalMass += (200.0f / 60) * (out.in1 / 255.0f) * .01f;
      }
    }
    assert(forwardCount <= 1);
    if (injected && failure == 0 && now >= injectAt + 100) {
      noPour(result.outputs);
    }
    if (injected && failure == 1 && now >= injectAt + 510) {
      stopped(result.outputs);
    }
    if (station.served() == 1 && previous == ServicePhase::Stabilizing &&
        station.phase() == ServicePhase::Filling) {
      secondStarted = true;
      assert(station.returnRemaining(2, now) > 0);
    }
    if (station.phase() == ServicePhase::Ready && !injected) {
      physicalMass = 0;
    }
    if (result.collected || result.interruptedMass) {
      orders.pop_front();
      newGlassAt = now + 1000;
    }
  }
  if (failure < 0) {
    assert(station.served() == 2 && secondStarted && !faultLatched);
  }
}
}  // namespace

int main() {
  testGlassDetectionAndTare();
  testGlassAndQueueLifecycle();
  testEveryPumpPair();
  testManualTakeover();
  testResumeAndManualDoses();
  testWithdrawalAdvancesQueue();
  testSixParallelReturns();
  testSettingsFaultAndReboot();
  testCancelCalibrationWithoutScale();
  testCancellationReturn();
  testMotorPulse();
  testInvalidInputs();
  simulatePhysicalService(-1, 0);
  for (int fault = 0; fault < 3; ++fault) {
    for (uint32_t now = 0; now <= 12000; now += 37) {
      simulatePhysicalService(fault, now);
    }
  }
  std::cout << "PASS: vrai StationControl, 36 paires de pompes, cycle du verre, 975 défauts "
               "injectés, deux boissons sans attente des retours.\n";
}
