#pragma once
#include <cstddef>
#include <cstdint>
#include <cstring>
#include <string>
#include <unordered_map>
#include <vector>
namespace fakeNvs {
inline std::unordered_map<std::string, std::vector<uint8_t>> values;
inline bool failWrite = false, tornWrite = false;
}  // namespace fakeNvs
class Preferences {
 public:
  bool begin(const char* name, bool) {
    prefix_ = std::string(name) + "/";
    return true;
  }
  size_t getBytesLength(const char* key) {
    return fakeNvs::values[prefix_ + key].size();
  }
  size_t getBytes(const char* key, void* output, size_t maximum) {
    const auto& value = fakeNvs::values[prefix_ + key];
    if (maximum < value.size()) {
      return 0;
    }
    memcpy(output, value.data(), value.size());
    return value.size();
  }
  size_t putBytes(const char* key, const void* input, size_t length) {
    if (fakeNvs::failWrite) {
      return 0;
    }
    const auto* bytes = static_cast<const uint8_t*>(input);
    const size_t written = fakeNvs::tornWrite ? length / 2 : length;
    fakeNvs::values[prefix_ + key] = std::vector<uint8_t>(bytes, bytes + written);
    return written;
  }

 private:
  std::string prefix_;
};
