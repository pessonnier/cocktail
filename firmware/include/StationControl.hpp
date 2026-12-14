#pragma once

#include <array>
#include <cmath>

#include "ControlLimits.hpp"
#include "DoseControl.hpp"
#include "PumpReturnControl.hpp"

namespace cocktail {
enum class ServicePhase {
  Waiting,
  Stabilizing,
  Filling,
  Settling,
  Returning,
  Ready,
  TestingMotor,
  Calibrating,
  Fault
};

inline const char* phaseName(ServicePhase phase) {
  switch (phase) {
    case ServicePhase::Waiting:
      return "waiting";
    case ServicePhase::Stabilizing:
      return "stabilizing";
    case ServicePhase::Filling:
      return "filling";
    case ServicePhase::Settling:
      return "settling";
    case ServicePhase::Returning:
      return "returning";
    case ServicePhase::Ready:
      return "ready";
    case ServicePhase::TestingMotor:
      return "motor-test";
    case ServicePhase::Calibrating:
      return "calibrating";
    case ServicePhase::Fault:
      return "fault";
  }
  return "fault";
}

struct IngredientDose {
  int pump = 0;
  float grams = 0;
  uint8_t pwm = 0;
  float flowMlMin = 0;
  bool returnToBottle = false;
};

// Copie figée au début du service ; aucun accès JSON, Wi-Fi ou GPIO dans le contrôleur.
struct RecipePlan {
  std::array<IngredientDose, limits::MAX_INGREDIENTS> ingredients{};
  size_t count = 0;

  bool valid() const {
    if (!count || count > ingredients.size()) {
      return false;
    }
    float total = 0;
    for (size_t i = 0; i < count; ++i) {
      const auto& item = ingredients[i];
      if (item.pump < 1 || item.pump > hw::PUMP_SLOTS || !std::isfinite(item.grams) ||
          item.grams < limits::MIN_RECIPE_DOSE_G || item.grams > 500 || item.pwm < 80 ||
          !std::isfinite(item.flowMlMin) || item.flowMlMin < 10 || item.flowMlMin > 1000) {
        return false;
      }
      total += item.grams;
    }
    return total <= 500;
  }
};

struct ScaleObservation {
  uint32_t now = 0;
  uint32_t sensorAge = 0;
  float grossMass = 0;
  float stableMass = 0;
  bool sensorReady = false;
  bool stable = false;
  bool calibrated = false;
  bool emergency = false;
  float tolerance = limits::DEFAULT_MASS_TOLERANCE_G;

  bool usable() const {
    return sensorReady && sensorAge <= limits::SENSOR_TIMEOUT_MS && std::isfinite(grossMass);
  }
  bool empty() const {
    return usable() && std::fabs(grossMass) + tolerance < limits::EMPTY_PLATE_G;
  }
};

using PumpOutputs = std::array<PumpDuty, hw::PUMP_SLOTS>;

struct MotorTest {
  int pump;
  uint8_t pwm;
  bool reverse;
  uint32_t startedAt;

  uint32_t remainingMs(uint32_t now) const {
    const uint32_t elapsed = now - startedAt;
    constexpr uint32_t length = hw::DIRECTION_PAUSE_MS + limits::MOTOR_TEST_MS;
    return elapsed < length ? length - elapsed : 0;
  }
};

/** Séquence autonome, exécutée à chaque cycle moteur et directement dans les tests natifs.
 * Un service possède le verre ; les retours possèdent seulement leur propre moteur.
 * Un retrait en cours de dosage abandonne la commande sans la compter comme servie.
 */
class StationControl {
 public:
  struct TickResult {
    PumpOutputs outputs{};
    bool collected = false;
    std::optional<float> interruptedMass;
    struct CompletedDose {
      int pump;
      float target;
      float measured;
    };
    std::optional<CompletedDose> dose;
  };

  TickResult update(const ScaleObservation& scale, const RecipePlan* pendingRecipe) {
    TickResult result;
    if (scale.emergency) {
      fail("Arrêt d’urgence ouvert. Vérifiez le bouton et le câblage.");
    }
    if (calibrating_) {
      return result;
    }
    if (returns_.active() && !scale.usable()) {
      fail("Mesure de balance indisponible.");
    }
    if (phase_ == ServicePhase::Fault) {
      if (!scale.usable() || scale.grossMass < resumeFloor_ ||
          scale.grossMass + scale.tolerance > limits::MAX_GROSS_G) {
        recoverable_ = false;
      }
      return result;
    }

    int forwardPump = 0;
    uint8_t forwardPwm = 0;
    switch (phase_) {
      case ServicePhase::Filling:
      case ServicePhase::Settling:
        if (pendingRecipe && (scale.empty() || emptySince_)) {
          confirmWithdrawal(scale, result);
          return result;
        }
        updateDose(scale, pendingRecipe != nullptr, forwardPump, forwardPwm, result.dose);
        break;
      case ServicePhase::Ready:
        if (!scale.usable()) {
          fail("Mesure de balance indisponible.");
        } else if (scale.empty()) {
          ++served_;
          releaseGlass();
          result.collected = true;
        }
        break;
      case ServicePhase::TestingMotor:
        updateMotorTest(scale, pendingRecipe != nullptr, result.outputs);
        return result;
      case ServicePhase::Waiting:
      case ServicePhase::Stabilizing:
        updateWaiting(scale, pendingRecipe);
        break;
      case ServicePhase::Calibrating:
      case ServicePhase::Returning:
      case ServicePhase::Fault:
        break;
    }

    if (phase_ == ServicePhase::Fault) {
      return result;
    }
    const bool mayPour = phase_ == ServicePhase::Filling && glass_ && scale.usable();
    for (int pump = 1; pump <= hw::PUMP_SLOTS; ++pump) {
      result.outputs[pump - 1] =
          returns_.output(pump, scale.now, reversePwm_[pump - 1], forwardPump, forwardPwm, mayPour);
    }
    if (phase_ == ServicePhase::Returning && !returns_.active()) {
      phase_ = ServicePhase::Waiting;
    }
    return result;
  }

  void beginCancellationReturn(const ScaleObservation& scale,
                               const std::array<uint8_t, hw::PUMP_SLOTS>& pwm) {
    if (phase_ != ServicePhase::Waiting || scale.emergency || !scale.usable()) {
      return;
    }
    for (int pump = 1; pump <= hw::PUMP_SLOTS; ++pump) {
      if (pwm[pump - 1]) {
        reversePwm_[pump - 1] = pwm[pump - 1];
        needsPriming_[pump - 1] = true;
        returns_.begin(pump, scale.now);
      }
    }
    if (returns_.active()) {
      releaseGlass();
      phase_ = ServicePhase::Returning;
    }
  }

  // Les messages transmis à fail() doivent vivre aussi longtemps que le contrôleur.
  void fail(const char* message) {
    returns_.cancel();
    if (!calibrating_) {
      phase_ = ServicePhase::Fault;
    }
    fault_ = message;
    recoverable_ = false;
    timingGlass_ = false;
    emptySince_.reset();
  }

  bool canResume(const ScaleObservation& scale) const {
    return phase_ == ServicePhase::Fault && recoverable_ && glass_ && tareCaptured_ &&
           !scale.emergency && scale.calibrated && scale.usable() && scale.stable &&
           scale.grossMass >= resumeFloor_ &&
           scale.grossMass + scale.tolerance <= limits::MAX_GROSS_G &&
           scale.stableMass >= resumeFloor_ &&
           scale.stableMass + scale.tolerance <= limits::MAX_GROSS_G;
  }

  bool resume(const ScaleObservation& scale) {
    if (!canResume(scale)) {
      return false;
    }
    fault_ = "";
    recoverable_ = false;
    beginIngredient(scale, ingredientStart_);
    return true;
  }

  bool canTakeOver(const ScaleObservation& scale) const {
    if (phase_ == ServicePhase::Fault) {
      return canResume(scale);
    }
    return (phase_ == ServicePhase::Filling || phase_ == ServicePhase::Settling ||
            phase_ == ServicePhase::Ready) &&
           tareCaptured_ && !emptySince_ && scale.calibrated && scale.usable() &&
           !scale.emergency &&
           scale.grossMass >= glassTare_ - limits::MASS_DROP_G + scale.tolerance &&
           scale.grossMass + scale.tolerance <= limits::MAX_GROSS_G;
  }

  bool takeOver(const ScaleObservation& scale) {
    if (!canTakeOver(scale)) {
      return false;
    }
    returns_.cancel();
    if (phase_ != ServicePhase::Ready) {
      if (phase_ == ServicePhase::Fault) {
        resume(scale);
      }
      recipe_.ingredients[0] = recipe_.ingredients[ingredientIndex_];
      recipe_.count = 1;
      ingredientIndex_ = 0;
      dose_.stopAndMeasure(scale.now);
      phase_ = ServicePhase::Settling;
    }
    return true;
  }

  bool startManual(const ScaleObservation& scale, const RecipePlan& plan) {
    if ((phase_ != ServicePhase::Waiting && phase_ != ServicePhase::Ready) || !tareCaptured_ ||
        !scale.calibrated || !scale.usable() || !scale.stable || !std::isfinite(scale.stableMass) ||
        scale.emergency || !plan.valid() || plan.count != 1 ||
        scale.stableMass <= limits::MIN_GLASS_G + scale.tolerance ||
        scale.grossMass < glassTare_ - limits::MASS_DROP_G + scale.tolerance ||
        scale.grossMass + scale.tolerance > limits::MAX_GROSS_G ||
        scale.stableMass + plan.ingredients[0].grams + scale.tolerance > limits::MAX_GROSS_G ||
        std::max(0.0f, netMass(scale.stableMass)) + plan.ingredients[0].grams > 500) {
      return false;
    }
    recipe_ = plan;
    ingredientIndex_ = 0;
    beginIngredient(scale, netMass(scale.stableMass));
    return true;
  }

  bool finishManual(uint32_t now) {
    if (phase_ != ServicePhase::Filling) {
      return false;
    }
    dose_.stopAndMeasure(now);
    phase_ = ServicePhase::Settling;
    return true;
  }

  float ingredientMass(float grossMass) const {
    return std::max(0.0f, netMass(grossMass) - ingredientStart_);
  }

  bool resetFault(const ScaleObservation& scale) {
    if (phase_ != ServicePhase::Fault || scale.emergency || !scale.usable() ||
        (scale.calibrated && !scale.empty())) {
      return false;
    }
    fault_ = "";
    recoverable_ = false;
    phase_ = ServicePhase::Waiting;
    glass_ = false;
    plateLoaded_ = false;
    tareCaptured_ = false;
    timingGlass_ = false;
    return true;
  }

  // active() inclut le retour échu dont la sortie n'a pas encore été coupée par update().
  bool canConfigure() const {
    return phase_ == ServicePhase::Waiting && !plateLoaded_ && !calibrating_ && !returns_.active();
  }
  bool canTestMotor(const ScaleObservation& scale) const {
    return canConfigure() && !scale.emergency && (!scale.calibrated || scale.empty());
  }
  bool startMotorTest(const ScaleObservation& scale, int pump, uint8_t pwm, bool reverse) {
    if (!canTestMotor(scale) || pump < 1 || pump > hw::PUMP_SLOTS || !pwm) {
      return false;
    }
    releaseGlass();
    motorTest_ = {pump, pwm, reverse, scale.now};
    phase_ = ServicePhase::TestingMotor;
    return true;
  }
  bool stopMotorTest() {
    if (phase_ != ServicePhase::TestingMotor) {
      return false;
    }
    releaseGlass();
    return true;
  }
  const MotorTest* motorTest() const {
    return phase_ == ServicePhase::TestingMotor ? &motorTest_ : nullptr;
  }
  bool canStoreManualRecipe() const {
    return (phase_ == ServicePhase::Waiting || phase_ == ServicePhase::Ready) && !returns_.active();
  }
  bool startCalibration(const ScaleObservation& scale) {
    if (calibrating_) {
      return false;
    }
    const bool interrupted = phase_ == ServicePhase::Filling || phase_ == ServicePhase::Settling ||
                             phase_ == ServicePhase::Ready || returns_.active();
    releaseGlass();
    recoverable_ = false;
    calibrating_ = true;
    phase_ = ServicePhase::Calibrating;
    if (scale.emergency) {
      fail("Arrêt d’urgence ouvert. Vérifiez le bouton et le câblage.");
    } else if (interrupted) {
      fail("Service interrompu pour l’étalonnage. Videz le plateau avant de réarmer.");
    }
    return true;
  }
  bool finishCalibration(bool safeToResume = true) {
    if (!calibrating_) {
      return false;
    }
    calibrating_ = false;
    releaseGlass();
    if (*fault_) {
      phase_ = ServicePhase::Fault;
    } else if (!safeToResume) {
      fail("Étalonnage quitté. Vérifiez la balance et videz le plateau avant de réarmer.");
    }
    return true;
  }

  ServicePhase phase() const {
    return phase_;
  }
  const char* fault() const {
    return fault_;
  }
  bool glass() const {
    return glass_;
  }
  bool calibrating() const {
    return calibrating_;
  }
  size_t ingredientIndex() const {
    return ingredientIndex_;
  }
  uint32_t served() const {
    return served_;
  }
  float netMass(float grossMass) const {
    return tareCaptured_ ? grossMass - glassTare_ : grossMass;
  }
  bool tareCaptured() const {
    return tareCaptured_;
  }
  float glassTare() const {
    return glassTare_;
  }
  bool priming() const {
    return phase_ == ServicePhase::Filling && dose_.priming();
  }
  uint32_t returnRemaining(int pump, uint32_t now) const {
    return returns_.remaining(pump, now);
  }

 private:
  void updateMotorTest(const ScaleObservation& scale, bool hasOrder, PumpOutputs& outputs) {
    if (hasOrder) {
      fail("Essai moteur interrompu par une nouvelle commande. Réarmez la station.");
    } else if (scale.calibrated && !scale.usable()) {
      fail("Essai moteur interrompu. Mesure de balance indisponible.");
    } else if (scale.calibrated && !scale.empty()) {
      fail("Essai moteur interrompu. Retirez la charge du plateau et réarmez la station.");
    } else if (!motorTest_.remainingMs(scale.now)) {
      stopMotorTest();
    } else if (scale.now - motorTest_.startedAt >= hw::DIRECTION_PAUSE_MS) {
      const auto index = motorTest_.pump - 1;
      if (motorTest_.reverse) {
        outputs[index].in2 = motorTest_.pwm;
        needsPriming_[index] = true;
      } else {
        outputs[index].in1 = motorTest_.pwm;
      }
    }
  }

  void releaseGlass() {
    glass_ = plateLoaded_ = tareCaptured_ = timingGlass_ = false;
    phase_ = ServicePhase::Waiting;
    emptySince_.reset();
  }

  void confirmWithdrawal(const ScaleObservation& scale, TickResult& result) {
    // Couper les deux sens dès le premier échantillon de plateau vide.
    returns_.cancel();
    if (!scale.usable()) {
      fail("Mesure de balance indisponible.");
    } else if (!scale.empty()) {
      fail("Verre déplacé pendant le dosage. Videz-le avant de recommencer.");
    } else {
      const uint32_t sampleAt = scale.now - scale.sensorAge;
      if (!emptySince_) {
        emptySince_ = sampleAt;
      } else if (sampleAt - *emptySince_ >= limits::GLASS_REMOVAL_MS) {
        result.interruptedMass = lastNetMass_;
        releaseGlass();
      }
    }
  }

  void updateWaiting(const ScaleObservation& scale, const RecipePlan* pendingRecipe) {
    plateLoaded_ = scale.calibrated && scale.usable() &&
                   scale.grossMass + scale.tolerance >= limits::CONFIGURATION_PLATE_LOAD_G;
    if (!plateLoaded_ || scale.grossMass <= limits::MIN_GLASS_G + scale.tolerance ||
        scale.grossMass + scale.tolerance > limits::MAX_GLASS_G) {
      phase_ = ServicePhase::Waiting;
      timingGlass_ = false;
      glass_ = false;
      tareCaptured_ = false;
      return;
    }
    // Horodater les échantillons, pas les cycles qui réutilisent une ancienne mesure.
    const uint32_t sampleAt = scale.now - scale.sensorAge;
    if (!timingGlass_) {
      glassSince_ = sampleAt;
      timingGlass_ = true;
    }
    const bool stableGlass = scale.stable &&
                             scale.stableMass > limits::MIN_GLASS_G + scale.tolerance &&
                             scale.stableMass + scale.tolerance <= limits::MAX_GLASS_G;
    if (sampleAt - glassSince_ < limits::GLASS_DETECTION_MS || !stableGlass) {
      phase_ = ServicePhase::Stabilizing;
      glass_ = false;
      tareCaptured_ = false;
      return;
    }
    const bool readyToServe = pendingRecipe && pendingRecipe->valid();
    if (!tareCaptured_ || readyToServe) {
      glassTare_ = scale.stableMass;
    }
    glass_ = tareCaptured_ = true;
    if (!readyToServe) {
      phase_ = ServicePhase::Waiting;
      return;
    }
    recipe_ = *pendingRecipe;
    ingredientIndex_ = 0;
    beginIngredient(scale, 0);
  }

  void beginIngredient(const ScaleObservation& scale, float startNetMass) {
    const auto& item = recipe_.ingredients[ingredientIndex_];
    returns_.prepareForward(item.pump, scale.now);
    ingredientStart_ = startNetMass;
    lastNetMass_ = startNetMass;
    const uint32_t primingAllowance = item.returnToBottle || needsPriming_[item.pump - 1]
                                          ? hw::PUMP_RETURN_MS + limits::NO_PROGRESS_MS
                                          : 0;
    dose_.begin(item.grams, scale.now, item.pwm, item.flowMlMin, primingAllowance, scale.tolerance);
    phase_ = ServicePhase::Filling;
  }

  void updateDose(const ScaleObservation& scale, bool hasOrder, int& forwardPump,
                  uint8_t& forwardPwm, std::optional<TickResult::CompletedDose>& completed) {
    if (!hasOrder) {
      fail("Commande indisponible.");
      return;
    }
    if (!scale.usable()) {
      fail("Mesure de balance indisponible.");
      return;
    }
    if (scale.grossMass + scale.tolerance > limits::MAX_GROSS_G) {
      fail("Masse maximale sur le plateau dépassée.");
      return;
    }
    const auto& item = recipe_.ingredients[ingredientIndex_];
    const float minimumGross = glassTare_ - limits::MASS_DROP_G + scale.tolerance;
    const bool glassPresent = scale.grossMass >= minimumGross;
    const float stableNetMass = netMass(scale.stableMass);
    const std::optional<float> stableDoseMass =
        scale.stable ? std::optional{stableNetMass - ingredientStart_} : std::nullopt;
    const auto decision =
        dose_.update(netMass(scale.grossMass) - ingredientStart_, scale.now, scale.sensorAge,
                     glassPresent, scale.emergency, stableDoseMass);
    if (decision.fault) {
      fail(decision.fault);
      recoverable_ = decision.recoverable;
      resumeFloor_ = std::max(minimumGross, scale.grossMass - scale.tolerance);
      return;
    }
    lastNetMass_ = std::max(0.0f, netMass(scale.grossMass));
    if (!decision.done) {
      forwardPump = item.pump;
      forwardPwm = decision.pwm;
      phase_ = dose_.settling() ? ServicePhase::Settling : ServicePhase::Filling;
      return;
    }

    completed = TickResult::CompletedDose{item.pump, item.grams, std::max(0.0f, *stableDoseMass)};
    needsPriming_[item.pump - 1] = false;
    if (item.returnToBottle) {
      reversePwm_[item.pump - 1] = item.pwm;
      returns_.begin(item.pump, scale.now);
    }
    // Aucun délai de retour dans le chemin du service : seule la pause de sens
    // de la pompe réutilisée peut retenir le prochain versement.
    if (++ingredientIndex_ == recipe_.count) {
      phase_ = ServicePhase::Ready;
    } else {
      beginIngredient(scale, stableNetMass);
    }
  }

  ServicePhase phase_ = ServicePhase::Waiting;
  const char* fault_ = "";
  bool recoverable_ = false;
  float resumeFloor_ = 0;
  bool glass_ = false;
  bool plateLoaded_ = false;
  bool tareCaptured_ = false;
  bool calibrating_ = false;
  bool timingGlass_ = false;
  uint32_t glassSince_ = 0;
  std::optional<uint32_t> emptySince_;
  uint32_t served_ = 0;
  float glassTare_ = 0;
  float ingredientStart_ = 0;
  float lastNetMass_ = 0;
  size_t ingredientIndex_ = 0;
  RecipePlan recipe_;
  DoseControl dose_;
  MotorTest motorTest_{};
  PumpReturnControl returns_;
  std::array<bool, hw::PUMP_SLOTS> needsPriming_{};
  std::array<uint8_t, hw::PUMP_SLOTS> reversePwm_{};
};
}  // namespace cocktail
