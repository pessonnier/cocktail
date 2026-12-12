#pragma once

#include <cstddef>
#include <cstdint>

namespace cocktail::limits {
// Seuils du service. Les durées électriques et les broches viennent du manifeste matériel.
inline constexpr uint32_t CONTROL_PERIOD_MS = 10;
inline constexpr uint32_t SENSOR_TIMEOUT_MS = 500;
inline constexpr uint32_t GLASS_DETECTION_MS = 1000;
inline constexpr uint32_t GLASS_REMOVAL_MS = 100;
inline constexpr uint32_t DOSE_SETTLE_MS = 1000;
inline constexpr uint32_t MAX_DOSE_SETTLE_MS = 5000;
inline constexpr uint32_t NO_PROGRESS_MS = 5000;
inline constexpr uint32_t MAX_DOSE_MS = 180000;
inline constexpr uint32_t MOTOR_TEST_MS = 1000;
inline constexpr float EMPTY_PLATE_G = 5;
inline constexpr float CONFIGURATION_PLATE_LOAD_G = 15;
inline constexpr float MIN_GLASS_G = 20;
inline constexpr float MAX_GLASS_G = 500;
inline constexpr double DEFAULT_MASS_TOLERANCE_G = 0.2;
inline constexpr double MIN_MASS_TOLERANCE_G = 0.05;
inline constexpr double MAX_MASS_TOLERANCE_G = 2;
inline constexpr float MAX_GROSS_G = 1200;
inline constexpr float MASS_DROP_G = 8;
inline constexpr double MIN_RECIPE_DOSE_G = 0.1;
inline constexpr size_t MAX_INGREDIENTS = 16;
}  // namespace cocktail::limits
