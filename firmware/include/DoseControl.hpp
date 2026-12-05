#pragma once
#include <cmath>
#include <cstdint>
#include <algorithm>

namespace cocktail {
struct DoseDecision { uint8_t pwm = 0; bool done = false; const char* fault = nullptr; };
/** Contrôle autonome ; une perte du navigateur ne participe pas à cette décision. */
class DoseControl {
 public:
  void begin(float target, uint32_t now, uint8_t pwm, float flowMlMin, uint32_t primingAllowanceMs = 0) {
    target_ = target; start_ = lastProgress_ = now; lastMass_ = peak_ = 0; pwm_ = pwm;
    primingAllowance_ = primingAllowanceMs; primed_ = primingAllowanceMs == 0;
    deadline_ = std::min<uint32_t>(180000, static_cast<uint32_t>(target / (flowMlMin / 60.0f) * 4000 + 10000) + primingAllowanceMs);
    settling_ = false; settlingSince_ = 0;
  }
  DoseDecision update(float mass, uint32_t now, uint32_t sensorAge, bool glassPresent, bool emergency) {
    if (emergency) return {0, false, "Arrêt d’urgence"};
    if (sensorAge > 500 || !std::isfinite(mass)) return {0, false, "Mesure de balance indisponible"};
    if (!glassPresent || mass < peak_ - 8.0f) return {0, false, "Verre retiré ou déplacé. Videz-le avant de recommencer."};
    if (mass > target_ + 3.0f) return {0, false, "Masse dépassée. Vérifiez le dosage."};
    if (now - start_ > deadline_) return {0, false, "Durée de dosage dépassée"};
    peak_ = std::max(peak_, mass);
    if (mass >= std::min(1.0f, target_ * 0.5f)) primed_ = true;
    if (mass >= lastMass_ + 0.3f) { lastMass_ = mass; lastProgress_ = now; }
    if (mass >= target_ - 0.4f) { if (!settling_) { settling_ = true; settlingSince_ = now; } }
    if (settling_) {
      if (now - settlingSince_ < 1000) return {};
      if (mass >= target_ - 0.5f) return {0, true, nullptr};
      settling_ = false;
    }
    if ((!primed_ && now - start_ > primingAllowance_) || (primed_ && now - lastProgress_ > 5000)) return {0, false, "Le poids ne progresse plus. Vérifiez le réservoir et la pompe."};
    return {static_cast<uint8_t>(primed_ && mass > target_ - 6 ? std::max<int>(80, pwm_ * 0.55f) : pwm_), false, nullptr};
  }
  bool settling() const { return settling_; }
  bool priming() const { return !primed_; }
 private:
  float target_ = 0, lastMass_ = 0, peak_ = 0;
  uint32_t start_ = 0, lastProgress_ = 0, deadline_ = 0, settlingSince_ = 0, primingAllowance_ = 0;
  uint8_t pwm_ = 0;
  bool settling_ = false;
  bool primed_ = true;
};
}
