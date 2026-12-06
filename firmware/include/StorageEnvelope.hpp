#pragma once
#include <cstddef>
#include <cstdint>
#include <cstring>
namespace cocktail {
struct StorageHeader {
  uint32_t magic, revision, length, crc;
};
constexpr uint32_t STORAGE_MAGIC = 0x43435432;
inline uint32_t crc32(const uint8_t* data, size_t length) {
  uint32_t value = 0xFFFFFFFFu;
  for (size_t i = 0; i < length; i++) {
    value ^= data[i];
    for (uint8_t bit = 0; bit < 8; bit++) {
      value = (value >> 1) ^ (0xEDB88320u & (0u - (value & 1u)));
    }
  }
  return ~value;
}
inline bool validEnvelope(const uint8_t* bytes, size_t length) {
  if (length < sizeof(StorageHeader)) {
    return false;
  }
  StorageHeader header;
  memcpy(&header, bytes, sizeof header);
  return header.magic == STORAGE_MAGIC && header.length == length - sizeof header &&
         header.crc == crc32(bytes + sizeof header, header.length);
}
}  // namespace cocktail
