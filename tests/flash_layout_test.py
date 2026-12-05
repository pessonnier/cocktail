import importlib.util
from pathlib import Path
import tempfile
import unittest
from unittest.mock import MagicMock

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("flash_layout", ROOT / "firmware/flash_layout.py")
layout = importlib.util.module_from_spec(spec)
spec.loader.exec_module(layout)


class FlashLayoutTests(unittest.TestCase):
    def test_upload_images_do_not_overwrite_project_nvs(self):
        with tempfile.TemporaryDirectory() as temporary:
            image = Path(temporary) / "boot_app0.bin"
            image.write_bytes(bytes(8192))
            for bootloader_address in ["0x1000", "0x0"]:  # ESP32 et ESP32-S3.
                images = [
                    (bootloader_address, "bootloader.bin"),
                    ("0x8000", "partitions.bin"),
                    ("0xe000", image),
                ]
                app_address, result = layout.boot_flash_layout(images, ROOT / "firmware/partitions.csv")
                self.assertEqual(app_address, "0x30000")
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
                layout.boot_flash_layout([], partitions)

    def test_reads_application_offset_from_partition_table(self):
        with tempfile.TemporaryDirectory() as temporary:
            partitions = Path(temporary) / "partitions.csv"
            partitions.write_text(
                "updates,data,ota,0x39000,0x2000,\n"
                "firmware,app,ota_0,0x40000,0x180000,\n",
                encoding="utf-8",
            )
            image = Path(temporary) / "boot_app0.bin"
            image.write_bytes(bytes(8192))
            app_address, images = layout.boot_flash_layout([("0xe000", image)], partitions)
            self.assertEqual(app_address, "0x40000")
            self.assertEqual(images, [("0x39000", image)])

    def test_missing_or_unaligned_application_partition_stops_upload(self):
        cases = [
            ("", "ota_0.*absente"),
            ("app0,app,ota_0,0x31000,0x180000,\n", "applicative OTA invalide"),
        ]
        for app, error in cases:
            with self.subTest(app=app), tempfile.TemporaryDirectory() as temporary:
                partitions = Path(temporary) / "partitions.csv"
                partitions.write_text("otadata,data,ota,0x29000,0x2000,\n" + app, encoding="utf-8")
                with self.assertRaisesRegex(ValueError, error):
                    layout.boot_flash_layout([], partitions)

    def test_platformio_updates_effective_upload_flags_and_preserves_uploadfs(self):
        with tempfile.TemporaryDirectory(prefix="cocktail flash ") as temporary:
            image = Path(temporary) / "boot_app0.bin"
            image.write_bytes(bytes(8192))
            image_argument = str(image)
            for args, expected in (
                (["write_flash", "0xe000", image_argument],
                 ["write_flash", "0x29000", image_argument]),
                (["write_flash", "$FS_START"], ["write_flash", "$FS_START"]),
            ):
                with self.subTest(args=args):
                    values = {
                        "FLASH_EXTRA_IMAGES": [("0xe000", image_argument)],
                        "UPLOADERFLAGS": args,
                        "INTEGRATION_EXTRA_DATA": {},
                    }
                    env = MagicMock()
                    substitutions = {"$PROJECT_DIR": str(ROOT / "firmware"),
                                     "$UPLOAD_PROTOCOL": "esptool"}
                    env.subst.side_effect = lambda value: substitutions.get(value, value)
                    env.GetProjectOption.return_value = "partitions.csv"
                    env.get.side_effect = values.get
                    env.Replace.side_effect = values.update
                    env.__getitem__.side_effect = values.__getitem__
                    layout.configure_platformio(env)
                    self.assertEqual(values["ESP32_APP_OFFSET"], "0x30000")
                    self.assertEqual(values["UPLOADERFLAGS"], expected)

if __name__ == "__main__":
    unittest.main()
