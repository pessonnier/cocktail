#pragma once
#include <cmath>
#include <cstdint>
#include "HardwarePins.hpp"

namespace cocktail {
struct ReturnDecision { bool reverse = false, done = false; const char* fault = nullptr; };
/** Retour temporisé non bloquant. Le poids du verre continue d’être surveillé. */
class PumpReturnControl {
 public:
  void begin(uint32_t now, float mass) { start_ = now; mass_ = mass; active_ = true; }
  void cancel() { active_ = false; }
  uint32_t remaining(uint32_t now) const {
    if (!active_) return 0;
    const uint32_t elapsed = now - start_;
    const uint32_t running = elapsed > hw::DIRECTION_PAUSE_MS ? elapsed - hw::DIRECTION_PAUSE_MS : 0;
    return running >= hw::PUMP_RETURN_MS ? 0 : hw::PUMP_RETURN_MS - running;
  }
  ReturnDecision update(float mass, uint32_t now, uint32_t sensorAge, bool glassPresent, bool emergency) {
    if (!active_) return {};
    const char* fault = emergency ? "Arrêt d’urgence" : sensorAge > 500 || !std::isfinite(mass) ? "Mesure de balance indisponible" : !glassPresent || mass < mass_ - 8 ? "Verre retiré ou poids en baisse pendant le retour. Videz-le avant de recommencer." : nullptr;
    if (fault) { cancel(); return {false, false, fault}; }
    if (now - start_ < hw::DIRECTION_PAUSE_MS) return {};
    if (!remaining(now)) { cancel(); return {false, true, nullptr}; }
    return {true, false, nullptr};
  }
 private:
  uint32_t start_ = 0;
  float mass_ = 0;
  bool active_ = false;
};
struct PumpDuty { uint8_t in1 = 0, in2 = 0; };
inline PumpDuty pumpDuty(int slot, int selected, uint8_t pwm, bool reverse) {
  if (slot != selected) return {};
  return reverse ? PumpDuty{0, pwm} : PumpDuty{pwm, 0};
}
}
