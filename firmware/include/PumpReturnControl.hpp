#pragma once
#include <cstdint>

#include "HardwarePins.hpp"

namespace cocktail {
struct PumpDuty {
  uint8_t in1 = 0, in2 = 0;
};
/** Retours indépendants : une dose interrompt seulement le retour de sa pompe. */
class PumpReturnControl {
 public:
  void begin(int pump, uint32_t now) {
    if (!valid(pump)) {
      return;
    }
    auto& job = jobs_[pump - 1];
    job = {now, true, false};
  }
  void prepareForward(int pump, uint32_t now) {
    if (!valid(pump)) {
      return;
    }
    auto& job = jobs_[pump - 1];
    // Un retour échu peut encore commander le moteur jusqu’à ce cycle.
    if (job.active) {
      job = {now, false, true};
    }
  }
  bool forwardReady(int pump, uint32_t now) const {
    return valid(pump) && !jobs_[pump - 1].active &&
           (!jobs_[pump - 1].pause || now - jobs_[pump - 1].start >= hw::DIRECTION_PAUSE_MS);
  }
  void cancel() {
    for (auto& job : jobs_) {
      job = {};
    }
  }
  uint32_t remaining(int pump, uint32_t now) const {
    if (!valid(pump) || !jobs_[pump - 1].active) {
      return 0;
    }
    const uint32_t elapsed = now - jobs_[pump - 1].start;
    if (elapsed <= hw::DIRECTION_PAUSE_MS) {
      return hw::PUMP_RETURN_MS;
    }
    const uint32_t running = elapsed - hw::DIRECTION_PAUSE_MS;
    return running >= hw::PUMP_RETURN_MS ? 0 : hw::PUMP_RETURN_MS - running;
  }
  // Ne libérer les réglages qu'après application effective des sorties arrêtées.
  bool active() const {
    for (const auto& job : jobs_) {
      if (job.active) {
        return true;
      }
    }
    return false;
  }
  PumpDuty output(int pump, uint32_t now, uint8_t reversePwm, int forwardPump, uint8_t forwardPwm,
                  bool glassSafe) {
    if (!valid(pump)) {
      return {};
    }
    auto& job = jobs_[pump - 1];
    if (job.active && !remaining(pump, now)) {
      job = {now, false, true};
    }
    if (job.pause && now - job.start >= hw::DIRECTION_PAUSE_MS) {
      job.pause = false;
    }
    if (pump == forwardPump) {
      return {static_cast<uint8_t>(glassSafe && forwardReady(pump, now) ? forwardPwm : 0), 0};
    }
    return {0, static_cast<uint8_t>(
                   job.active && now - job.start >= hw::DIRECTION_PAUSE_MS ? reversePwm : 0)};
  }

 private:
  struct Job {
    uint32_t start = 0;
    bool active = false, pause = false;
  };
  Job jobs_[hw::PUMP_SLOTS] = {};
  static bool valid(int pump) {
    return pump >= 1 && pump <= hw::PUMP_SLOTS;
  }
};
}  // namespace cocktail
