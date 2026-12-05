"""Aligne l’image d’initialisation OTA sur la table de partitions du projet."""
import csv
from pathlib import Path

def align_flash_images(images, partition_file):
    with Path(partition_file).open(newline="", encoding="utf-8") as stream:
        rows = [row for row in csv.reader(stream) if row and not row[0].lstrip().startswith("#")]
    ota = next((row for row in rows if len(row) >= 5 and row[1].strip() == "data" and row[2].strip() == "ota"), None)
    if not ota:
        raise ValueError("Partition de données OTA absente ; téléversement non configuré.")
    offset, size = int(ota[3].strip(), 0), int(ota[4].strip(), 0)
    if offset % 0x1000 or size < 0x2000:
        raise ValueError("Partition de données OTA invalide.")
    aligned, found = [], False
    for address, image in images:
        if Path(str(image)).name == "boot_app0.bin":
            if Path(str(image)).stat().st_size > size:
                raise ValueError("L’image OTA dépasse sa partition.")
            address, found = hex(offset), True
        aligned.append((address, image))
    if not found:
        raise ValueError("Image d’initialisation OTA introuvable.")
    return aligned

if "Import" in globals():
    Import("env")
    partition_file = Path(env.subst("$PROJECT_DIR")) / env.GetProjectOption("board_build.partitions")
    env.Replace(FLASH_EXTRA_IMAGES=align_flash_images(env.get("FLASH_EXTRA_IMAGES", []), partition_file))
