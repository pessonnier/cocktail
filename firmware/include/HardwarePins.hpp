// Généré par tools/prepare_firmware.py depuis hardware/wiring.json.
#pragma once
#include <cstdint>
namespace hw {
constexpr const char* WIFI_SSID = "Code-Cocktails";
constexpr uint8_t PUMP_SLOTS = 6;
constexpr uint32_t PWM_HZ = 20000;
constexpr uint32_t PUMP_RETURN_MS = 10000, DIRECTION_PAUSE_MS = 50;
constexpr uint8_t PUMP_IN1[PUMP_SLOTS] = {25, 27, 18, 23, 21, 16};
constexpr uint8_t PUMP_IN2[PUMP_SLOTS] = {26, 14, 19, 13, 22, 17};
constexpr int8_t DEFAULT_PUMP_ENABLE[PUMP_SLOTS] = {-1, -1, 21, 22, -1, -1};
constexpr char DEFAULT_PUMP_CHANNEL[PUMP_SLOTS] = {0, 0, 'A', 'B', 0, 0};
constexpr uint8_t MOTOR_OUTPUT_PINS[] = {4, 13, 14, 16, 17, 18, 19, 21, 22, 23, 25, 26, 27};
constexpr uint8_t SCALE_DATA = 32, SCALE_CLOCK = 33, EMERGENCY_PIN = 34;
}
