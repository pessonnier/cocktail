#pragma once
#include <Preferences.h>

#include <vector>

#include "ConfigValidation.hpp"
#include "StorageEnvelope.hpp"
namespace cocktail {
class PersistentStore {
 public:
  bool begin() {
    return preferences_.begin("cocktails-v2", false);
  }
  bool load(JsonDocument& configuration) {
    bool found = false;
    for (const char* key : {"config-a", "config-b"}) {
      size_t length = preferences_.getBytesLength(key);
      if (length > 0) {
        hasStoredData_ = true;
      }
      if (length < sizeof(StorageHeader) || length > MAX_CONFIG_BYTES + sizeof(StorageHeader)) {
        continue;
      }
      std::vector<uint8_t> bytes(length);
      if (preferences_.getBytes(key, bytes.data(), length) != length ||
          !validEnvelope(bytes.data(), length)) {
        continue;
      }
      StorageHeader header;
      memcpy(&header, bytes.data(), sizeof header);
      JsonDocument candidate;
      const char* reason = nullptr;
      if (deserializeJson(candidate, bytes.data() + sizeof header, header.length) ||
          candidate["revision"].as<uint32_t>() != header.revision) {
        continue;
      }
      bool migrated = upgradeConfig(candidate);
      if (!validateConfig(candidate, reason)) {
        continue;
      }
      if (!found ||
          static_cast<int32_t>(header.revision - configuration["revision"].as<uint32_t>()) > 0) {
        configuration = std::move(candidate);
        active_ = key;
        found = true;
        needsMigration_ = migrated;
      }
    }
    return found;
  }
  bool needsMigration() const {
    return needsMigration_;
  }
  bool hasStoredData() const {
    return hasStoredData_;
  }
  bool save(JsonDocument& configuration) {
    String json;
    serializeJson(configuration, json);
    if (json.length() > MAX_CONFIG_BYTES || json.length() != measureJson(configuration)) {
      return false;
    }
    std::vector<uint8_t> bytes(sizeof(StorageHeader) + json.length());
    StorageHeader header{STORAGE_MAGIC, configuration["revision"].as<uint32_t>(),
                         static_cast<uint32_t>(json.length()),
                         crc32(reinterpret_cast<const uint8_t*>(json.c_str()), json.length())};
    memcpy(bytes.data(), &header, sizeof header);
    memcpy(bytes.data() + sizeof header, json.c_str(), json.length());
    const char* next = active_ == "config-a" ? "config-b" : "config-a";
    if (preferences_.putBytes(next, bytes.data(), bytes.size()) != bytes.size()) {
      return false;
    }
    std::vector<uint8_t> verify(bytes.size());
    if (preferences_.getBytesLength(next) != bytes.size() ||
        preferences_.getBytes(next, verify.data(), verify.size()) != verify.size() ||
        verify != bytes || !validEnvelope(verify.data(), verify.size())) {
      return false;
    }
    active_ = next;
    needsMigration_ = false;
    hasStoredData_ = true;
    return true;
  }

 private:
  bool needsMigration_ = false;
  bool hasStoredData_ = false;
  Preferences preferences_;
  String active_ = "config-b";
};
}  // namespace cocktail
