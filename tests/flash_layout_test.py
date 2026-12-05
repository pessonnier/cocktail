import importlib.util
from pathlib import Path
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("flash_layout", ROOT / "firmware/flash_layout.py")
layout = importlib.util.module_from_spec(spec)
spec.loader.exec_module(layout)

class FlashLayoutTests(unittest.TestCase):
    def test_ota_image_does_not_overwrite_project_nvs(self):
        with tempfile.TemporaryDirectory() as temporary:
            image = Path(temporary) / "boot_app0.bin"
            image.write_bytes(bytes(8192))
            for bootloader_address in ["0x1000", "0x0"]: # ESP32 et ESP32-S3.
                images = [(bootloader_address, "bootloader.bin"), ("0x8000", "partitions.bin"), ("0xe000", image)]
                result = layout.align_flash_images(images, ROOT / "firmware/partitions.csv")
                self.assertEqual(result[:2], images[:2])
                ota_address = int(result[2][0], 0)
                self.assertGreaterEqual(ota_address, 0x9000 + 0x20000)
                self.assertLessEqual(ota_address + image.stat().st_size, 0x2b000)
                self.assertEqual(ota_address, 0x29000)

    def test_missing_ota_partition_stops_configuration(self):
        with tempfile.TemporaryDirectory() as temporary:
            partitions = Path(temporary) / "partitions.csv"
            partitions.write_text("nvs,data,nvs,0x9000,0x20000,\n", encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "OTA absente"):
                layout.align_flash_images([], partitions)

if __name__ == "__main__":
    unittest.main()
