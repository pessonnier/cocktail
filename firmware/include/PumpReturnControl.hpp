#pragma once
#include <cstdint>
#include "HardwarePins.hpp"

namespace cocktail {
struct PumpDuty { uint8_t in1 = 0, in2 = 0; };
/** Independent reverse jobs; a new dose preempts only its own pump. */
class PumpReturnControl {
 public:
  void begin(int pump, uint32_t now) {
    if (!valid(pump)) return;
    auto& job = jobs_[pump - 1]; job = {now, true, false};
  }
  void prepareForward(int pump, uint32_t now) {
    if (!valid(pump)) return;
    auto& job = jobs_[pump - 1];
    // Even an expired job may still have been driven until this control tick.
    if (job.active) job = {now, false, true};
  }
  bool forwardReady(int pump, uint32_t now) const {
    return valid(pump) && !jobs_[pump - 1].active && (!jobs_[pump - 1].pause || now - jobs_[pump - 1].start >= hw::DIRECTION_PAUSE_MS);
  }
  void cancel() { for (auto& job : jobs_) job = {}; }
  uint32_t remaining(int pump, uint32_t now) const {
    if (!valid(pump) || !jobs_[pump - 1].active) return 0;
    const uint32_t elapsed = now - jobs_[pump - 1].start;
    return elapsed >= hw::PUMP_RETURN_MS + hw::DIRECTION_PAUSE_MS ? 0 :
      hw::PUMP_RETURN_MS - (elapsed > hw::DIRECTION_PAUSE_MS ? elapsed - hw::DIRECTION_PAUSE_MS : 0);
  }
  bool busy(uint32_t now) const {
    for (int p = 1; p <= hw::PUMP_SLOTS; ++p) if (remaining(p, now)) return true;
    return false;
  }
  PumpDuty output(int pump, uint32_t now, uint8_t reversePwm, int forwardPump, uint8_t forwardPwm, bool glassSafe) {
    if (!valid(pump)) return {};
    auto& job = jobs_[pump - 1];
    if (job.active && !remaining(pump, now)) job = {now, false, true};
    if (job.pause && now - job.start >= hw::DIRECTION_PAUSE_MS) job.pause = false;
    if (pump == forwardPump) return {static_cast<uint8_t>(glassSafe && forwardReady(pump, now) ? forwardPwm : 0), 0};
    return {0, static_cast<uint8_t>(job.active && now - job.start >= hw::DIRECTION_PAUSE_MS ? reversePwm : 0)};
  }
 private:
  struct Job { uint32_t start = 0; bool active = false, pause = false; };
  Job jobs_[hw::PUMP_SLOTS] = {};
  static bool valid(int pump) { return pump >= 1 && pump <= hw::PUMP_SLOTS; }
};
}
