#pragma once

#include <array>
#include <cmath>

#include "ControlLimits.hpp"
#include "DoseControl.hpp"
#include "PumpReturnControl.hpp"

namespace cocktail {
enum class ServicePhase { Waiting, Stabilizing, Filling, Settling, Ready, Calibrating, Fault };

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
    case ServicePhase::Ready:
      return "ready";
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
          item.grams < 1 || item.grams > 500 || item.pwm < 80 || !std::isfinite(item.flowMlMin) ||
          item.flowMlMin < 10 || item.flowMlMin > 1000) {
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

  bool usable() const {
    return sensorReady && sensorAge <= limits::SENSOR_TIMEOUT_MS && std::isfinite(grossMass);
  }
  bool empty() const {
    return usable() && std::fabs(grossMass) < limits::EMPTY_PLATE_G;
  }
};

using PumpOutputs = std::array<PumpDuty, hw::PUMP_SLOTS>;

/** Séquence autonome, exécutée à chaque cycle moteur et directement dans les tests natifs.
 * Un service possède le verre ; les retours possèdent seulement leur propre moteur.
 * `collected` n'est émis qu'après Ready et un plateau observé vide.
 */
class StationControl {
 public:
  struct TickResult {
    PumpOutputs outputs{};
    bool collected = false;
  };

  TickResult update(const ScaleObservation& scale, const RecipePlan* pendingRecipe) {
    TickResult result;
    if (scale.emergency) {
      fail("Arrêt d’urgence ouvert. Vérifiez le bouton et le câblage.");
    }
    if (returns_.active() && !scale.usable()) {
      fail("Mesure de balance indisponible.");
    }
    if (phase_ == ServicePhase::Fault) {
      return result;
    }

    int forwardPump = 0;
    uint8_t forwardPwm = 0;
    switch (phase_) {
      case ServicePhase::Filling:
      case ServicePhase::Settling:
        updateDose(scale, pendingRecipe != nullptr, forwardPump, forwardPwm);
        break;
      case ServicePhase::Ready:
        if (!scale.usable()) {
          fail("Mesure de balance indisponible.");
        } else if (scale.empty()) {
          ++served_;
          glass_ = false;
          plateLoaded_ = false;
          tareCaptured_ = false;
          phase_ = ServicePhase::Waiting;
          timingGlass_ = false;
          result.collected = true;
        }
        break;
      case ServicePhase::Waiting:
      case ServicePhase::Stabilizing:
        updateWaiting(scale, pendingRecipe);
        break;
      case ServicePhase::Calibrating:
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
    return result;
  }

  // Les messages transmis à fail() doivent vivre aussi longtemps que le contrôleur.
  void fail(const char* message) {
    returns_.cancel();
    phase_ = ServicePhase::Fault;
    fault_ = message;
    timingGlass_ = false;
  }

  bool resetFault(const ScaleObservation& scale) {
    if (phase_ != ServicePhase::Fault || scale.emergency || !scale.usable() ||
        (scale.calibrated && !scale.empty())) {
      return false;
    }
    fault_ = "";
    phase_ = calibrating_ ? ServicePhase::Calibrating : ServicePhase::Waiting;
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
  bool startCalibration(const ScaleObservation& scale) {
    if (!canConfigure() || scale.emergency) {
      return false;
    }
    tareCaptured_ = false;
    calibrating_ = true;
    phase_ = ServicePhase::Calibrating;
    return true;
  }
  bool finishCalibration() {
    if (phase_ != ServicePhase::Calibrating) {
      return false;
    }
    calibrating_ = false;
    glass_ = false;
    plateLoaded_ = false;
    tareCaptured_ = false;
    phase_ = ServicePhase::Waiting;
    timingGlass_ = false;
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
  void updateWaiting(const ScaleObservation& scale, const RecipePlan* pendingRecipe) {
    plateLoaded_ =
        scale.calibrated && scale.usable() && scale.grossMass >= limits::CONFIGURATION_PLATE_LOAD_G;
    if (!plateLoaded_ || scale.grossMass <= limits::MIN_GLASS_G ||
        scale.grossMass > limits::MAX_GLASS_G) {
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
    const bool stableGlass = scale.stable && scale.stableMass > limits::MIN_GLASS_G &&
                             scale.stableMass <= limits::MAX_GLASS_G;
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
    beginIngredient(scale.now, 0);
  }

  void beginIngredient(uint32_t now, float startNetMass) {
    const auto& item = recipe_.ingredients[ingredientIndex_];
    returns_.prepareForward(item.pump, now);
    ingredientStart_ = startNetMass;
    const uint32_t primingAllowance =
        item.returnToBottle ? hw::PUMP_RETURN_MS + limits::NO_PROGRESS_MS : 0;
    dose_.begin(item.grams, now, item.pwm, item.flowMlMin, primingAllowance);
    phase_ = ServicePhase::Filling;
  }

  void updateDose(const ScaleObservation& scale, bool hasOrder, int& forwardPump,
                  uint8_t& forwardPwm) {
    if (!hasOrder) {
      fail("Commande indisponible.");
      return;
    }
    if (!scale.usable()) {
      fail("Mesure de balance indisponible.");
      return;
    }
    const auto& item = recipe_.ingredients[ingredientIndex_];
    const bool glassPresent = scale.grossMass >= glassTare_ - limits::MASS_DROP_G &&
                              scale.grossMass <= limits::MAX_GROSS_G;
    const float stableNetMass = netMass(scale.stableMass);
    const std::optional<float> stableDoseMass =
        scale.stable ? std::optional{stableNetMass - ingredientStart_} : std::nullopt;
    const auto decision =
        dose_.update(netMass(scale.grossMass) - ingredientStart_, scale.now, scale.sensorAge,
                     glassPresent, scale.emergency, stableDoseMass);
    if (decision.fault) {
      fail(decision.fault);
      return;
    }
    if (!decision.done) {
      forwardPump = item.pump;
      forwardPwm = decision.pwm;
      phase_ = dose_.settling() ? ServicePhase::Settling : ServicePhase::Filling;
      return;
    }

    if (item.returnToBottle) {
      reversePwm_[item.pump - 1] = item.pwm;
      returns_.begin(item.pump, scale.now);
    }
    // Aucun délai de retour dans le chemin du service : seule la pause de sens
    // de la pompe réutilisée peut retenir le prochain versement.
    if (++ingredientIndex_ == recipe_.count) {
      phase_ = ServicePhase::Ready;
    } else {
      beginIngredient(scale.now, stableNetMass);
    }
  }

  ServicePhase phase_ = ServicePhase::Waiting;
  const char* fault_ = "";
  bool glass_ = false;
  bool plateLoaded_ = false;
  bool tareCaptured_ = false;
  bool calibrating_ = false;
  bool timingGlass_ = false;
  uint32_t glassSince_ = 0;
  uint32_t served_ = 0;
  float glassTare_ = 0;
  float ingredientStart_ = 0;
  size_t ingredientIndex_ = 0;
  RecipePlan recipe_;
  DoseControl dose_;
  PumpReturnControl returns_;
  std::array<uint8_t, hw::PUMP_SLOTS> reversePwm_{};
};
}  // namespace cocktail
