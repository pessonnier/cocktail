#pragma once
#include <Arduino.h>
#include <driver/gpio.h>

namespace cocktail {
/** Lecture bornée à 25 impulsions : aucun wait_ready bloquant dans la tâche moteur. */
class Hx711Reader {
 public:
  void begin(uint8_t data, uint8_t clock) {
    data_ = static_cast<gpio_num_t>(data);
    clock_ = static_cast<gpio_num_t>(clock);
    pinMode(data, INPUT);
    digitalWrite(clock, LOW);
    pinMode(clock, OUTPUT);
  }
  bool poll(long& raw) {
    if (gpio_get_level(data_) != 0) {
      return false;
    }
    uint32_t bits = 0;
    portENTER_CRITICAL(&mux_);
    for (uint8_t bit = 0; bit < 24; bit++) {
      gpio_set_level(clock_, 1);
      delayMicroseconds(1);
      bits = (bits << 1) | gpio_get_level(data_);
      gpio_set_level(clock_, 0);
      delayMicroseconds(1);
    }
    // Impulsion 25 : canal A, gain 128 pour la conversion suivante.
    gpio_set_level(clock_, 1);
    delayMicroseconds(1);
    gpio_set_level(clock_, 0);
    portEXIT_CRITICAL(&mux_);
    raw = static_cast<int32_t>((bits & 0x800000) ? bits | 0xFF000000 : bits);
    return true;
  }

 private:
  gpio_num_t data_ = GPIO_NUM_32, clock_ = GPIO_NUM_33;
  portMUX_TYPE mux_ = portMUX_INITIALIZER_UNLOCKED;
};
}  // namespace cocktail
