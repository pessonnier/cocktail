"""Aligne les adresses de téléversement sur la table de partitions du projet."""

import csv
from pathlib import Path


def boot_flash_layout(images, partition_file):
    with Path(partition_file).open(newline="", encoding="utf-8") as stream:
        regions = {
            (kind.strip(), subtype.strip()): (offset.strip(), size.strip())
            for name, kind, subtype, offset, size, *_ in (
                row for row in csv.reader(stream)
                if len(row) >= 5 and not row[0].lstrip().startswith("#")
            )
        }

    ota = regions.get(("data", "ota"))
    if ota is None:
        raise ValueError("Partition de données OTA absente.")
    ota_offset, ota_size = (int(value, 0) for value in ota)
    if ota_offset <= 0 or ota_offset % 0x1000 or ota_size < 0x2000:
        raise ValueError("Partition de données OTA invalide.")

    app = regions.get(("app", "ota_0"))
    if app is None:
        raise ValueError("Première partition applicative OTA (ota_0) absente.")
    app_offset = int(app[0], 0)
    if app_offset <= 0 or app_offset % 0x10000 or app_offset < ota_offset + ota_size:
        raise ValueError("Adresse de la première partition applicative OTA invalide.")

    aligned = []
    found = False
    for address, image in images:
        if Path(str(image)).name == "boot_app0.bin":
            if Path(str(image)).stat().st_size > ota_size:
                raise ValueError("L’image OTA dépasse sa partition.")
            address = hex(ota_offset)
            found = True
        aligned.append((address, image))
    if not found:
        raise ValueError("Image d’initialisation OTA introuvable.")
    return hex(app_offset), aligned


def configure_platformio(env):
    partition_file = Path(env.subst("$PROJECT_DIR")) / env.GetProjectOption("board_build.partitions")
    app_offset, images = boot_flash_layout(env.get("FLASH_EXTRA_IMAGES", []), partition_file)
    # Le profil Arduino garde normalement l’adresse d’upload de sa carte, 0x10000.
    env.Replace(ESP32_APP_OFFSET=app_offset, FLASH_EXTRA_IMAGES=images)
    env.BoardConfig().update("upload.offset_address", app_offset)
    env["INTEGRATION_EXTRA_DATA"]["application_offset"] = app_offset

    # Le script de la plateforme a déjà copié les images auxiliaires dans la
    # commande esptool. Répercuter la correction dans ses arguments effectifs.
    if env.subst("$UPLOAD_PROTOCOL") == "esptool":
        flags = list(env.get("UPLOADERFLAGS", []))
        for offset, image in images:
            if Path(str(image)).name == "boot_app0.bin":
                path = env.subst(str(image))
                if path in flags:
                    flags[flags.index(path) - 1] = offset
        env.Replace(UPLOADERFLAGS=flags)


if "Import" in globals():
    Import("env")
    configure_platformio(env)
