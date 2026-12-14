#pragma once
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <optional>

#include "ControlLimits.hpp"

namespace cocktail {
struct DoseDecision {
  uint8_t pwm = 0;
  bool done = false;
  const char* fault = nullptr;
  bool recoverable = false;
};
/** Contrôle autonome ; une perte du navigateur ne participe pas à cette décision. */
class DoseControl {
 public:
  void begin(float target, uint32_t now, uint8_t pwm, float flowMlMin,
             uint32_t primingAllowanceMs = 0,
             float massTolerance = limits::DEFAULT_MASS_TOLERANCE_G) {
    target_ = target;
    tolerance_ = std::min(massTolerance, target * 0.25f);
    dropLimit_ = limits::MASS_DROP_G - massTolerance;
    start_ = lastProgress_ = now;
    lastMass_ = peak_ = 0;
    pwm_ = pwm;
    primingAllowance_ = primingAllowanceMs;
    primed_ = primingAllowanceMs == 0;
    // Quatre fois le temps nominal, plus marge ; cette échéance ne ralentit pas le dosage.
    deadline_ = std::min<uint32_t>(
        limits::MAX_DOSE_MS,
        static_cast<uint32_t>(target / (flowMlMin / 60.0f) * 4000 + 10000) + primingAllowanceMs);
    settling_ = false;
    settlingSince_ = 0;
    topUpSampleAt_.reset();
    dropSince_.reset();
    manualStop_ = false;
  }
  void stopAndMeasure(uint32_t now) {
    settling_ = manualStop_ = true;
    settlingSince_ = now;
  }
  DoseDecision update(float mass, uint32_t now, uint32_t sensorAge, bool glassPresent,
                      bool emergency, std::optional<float> stableMass) {
    if (emergency) {
      return {0, false, "Arrêt d’urgence"};
    }
    if (sensorAge > limits::SENSOR_TIMEOUT_MS || !std::isfinite(mass)) {
      return {0, false, "Mesure de balance indisponible"};
    }
    if (!glassPresent) {
      return {0, false, "Verre retiré ou déplacé. Videz-le avant de recommencer."};
    }
    if (!manualStop_ && now - start_ > deadline_) {
      return {0, false, "Durée de dosage dépassée"};
    }
    if (mass < peak_ - dropLimit_) {
      if (!dropSince_) {
        dropSince_ = now;
      }
      if (now - *dropSince_ >= limits::NO_PROGRESS_MS) {
        return {0, false, "Baisse de poids persistante. Vérifiez le verre."};
      }
      return {};
    }
    if (dropSince_) {
      dropSince_.reset();
      lastProgress_ = now;
    }
    peak_ = std::max(peak_, mass);
    if (mass >= std::min(std::max(1.0f, tolerance_), target_ * 0.5f)) {
      primed_ = true;
    }
    if (mass >= lastMass_ + tolerance_) {
      lastMass_ = mass;
      lastProgress_ = now;
    }
    const uint32_t sampleAt = now - sensorAge;
    if (!settling_ && mass >= target_ - tolerance_ && topUpSampleAt_ != sampleAt) {
      settling_ = true;
      settlingSince_ = now;
    }
    // Laisser tomber les dernières gouttes et confirmer le poids avant la dose suivante.
    if (settling_) {
      const uint32_t elapsed = now - settlingSince_;
      if (elapsed < limits::DOSE_SETTLE_MS) {
        return {};
      }
      if (!stableMass || !std::isfinite(*stableMass)) {
        if (elapsed >= limits::MAX_DOSE_SETTLE_MS) {
          return {0, false, "Poids instable après l’arrêt de la pompe.", !manualStop_};
        }
        return {};
      }
      if (manualStop_ || *stableMass >= target_ - tolerance_) {
        return {0, true, nullptr};
      }
      settling_ = false;
      lastProgress_ = now;
      // L'appoint doit obtenir une nouvelle mesure avant de pouvoir s'arrêter à nouveau.
      topUpSampleAt_ = sampleAt;
    }
    if ((!primed_ && now - start_ > primingAllowance_) ||
        (primed_ && now - lastProgress_ > limits::NO_PROGRESS_MS)) {
      return {0, false, "Le poids ne progresse plus. Vérifiez le réservoir et la pompe.", true};
    }
    return {static_cast<uint8_t>(primed_ && mass + tolerance_ > target_ - 6
                                     ? std::max<int>(80, pwm_ * 0.55f)
                                     : pwm_),
            false, nullptr};
  }
  bool settling() const {
    return settling_;
  }
  bool priming() const {
    return !primed_;
  }

 private:
  float target_ = 0, lastMass_ = 0, peak_ = 0;
  float tolerance_ = limits::DEFAULT_MASS_TOLERANCE_G;
  float dropLimit_ = limits::MASS_DROP_G;
  uint32_t start_ = 0, lastProgress_ = 0, deadline_ = 0, settlingSince_ = 0, primingAllowance_ = 0;
  std::optional<uint32_t> topUpSampleAt_, dropSince_;
  uint8_t pwm_ = 0;
  bool settling_ = false;
  bool primed_ = true;
  bool manualStop_ = false;
};
}  // namespace cocktail
