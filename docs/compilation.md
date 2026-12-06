# Environnement de compilation

Python 3 et Node.js 24 sont nécessaires aux scripts de préparation.
Python 3.12 est la version de référence pour les compilations.
Les outils et caches locaux restent dans `.venv/`, `.platformio/` et
`firmware/.pio/`, exclus de Git. Aucun script d’installation ne téléverse un
programme sur une carte.

| Profil | Carte | Programme compilé |
| --- | --- | --- |
| `esp32dev`, par défaut | ESP32-DevKitC V4 / WROOM-32, flash 4 Mo | Station complète, pompes et HX711 |
| `esp32s3`, explicite | Profil provisoire ESP32-S3-DevKitC-1-N8, flash 8 Mo, sans PSRAM | Vérification des bibliothèques, sans commande matérielle |

La variante précise de S3 devra être confirmée avant son utilisation. Le profil
compile uniquement `firmware/src/s3_check.cpp` ; il ne configure aucun GPIO de
pompe ou de balance. Le schéma de branchement existant concerne le DevKit V4.

## Installation standard

Depuis la racine du dépôt :

```sh
python3 tools/setup_firmware.py
python3 tools/pio.py --version
python3 tools/pio.py pkg list --project-dir firmware
```

Le script installe PlatformIO Core 6.1.18 dans un environnement Python local,
puis les paquets des deux profils. `tools/pio.py` emploie toujours ce Python et un
cache local inscriptible. `--core-only` installe seulement PlatformIO.

### Windows / PowerShell

Les commandes ci-dessus fonctionnent aussi dans PowerShell. Le Python local est
`.venv\Scripts\python.exe` sous Windows, et `.venv/bin/python` sous Linux/macOS.
L’installation et le lanceur choisissent automatiquement le bon chemin ; il n’est
pas nécessaire d’activer l’environnement virtuel dans le terminal.

Après une mise à jour du dépôt, relancer `python3 tools/setup_firmware.py` réutilise
l’environnement déjà créé et les téléchargements présents. Un ancien échec
`WinError 2` provenant du chemin `bin/python` se corrige en récupérant le script
mis à jour, puis en relançant la même commande.

Pour lancer PlatformIO, utiliser `python3 tools/pio.py ...` dans PowerShell.
Le raccourci sans extension `tools/pio` est conservé pour les terminaux Unix.

#### Détecter le port USB sous Windows

Débrancher le +5 V ATX de l’ESP32 avant de connecter la carte au PC avec un câble
USB de données. Comparer la liste des ports avant et après le branchement avec
cette commande.

```powershell
python3 tools/pio.py device list
```

- **Un nouveau port `COM` apparaît.** Noter son numéro. Pour un DevKitC V4 équipé
  d’un CP210x, le Gestionnaire de périphériques le liste sous **Ports (COM et LPT)**
  avec le nom **Silicon Labs CP210x USB to UART Bridge**.
- **Aucun nouveau port `COM` n’apparaît.** Ouvrir le Gestionnaire de périphériques
  (`devmgmt.msc`). Si le CP210x figure dans **Autres périphériques**, extraire
  l’archive du pilote, faire un clic droit sur le périphérique, choisir **Mettre à
  jour le pilote**, puis indiquer le dossier extrait en incluant les sous-dossiers.
  Rebrancher la carte et relancer `python3 tools/pio.py device list`. Si Windows
  ne détecte aucun périphérique au branchement, essayer un autre câble USB de
  données ou un autre port USB du PC.
  [Télécharger le pilote CP210x Universal Windows (Silicon Labs)](https://www.silabs.com/documents/public/software/CP210x_Universal_Windows_Driver.zip)

Si PlatformIO affiche `Please specify upload_port`, passer le port repéré avec
`--upload-port`. Remplacer `COM7` par le port de la carte, puis téléverser le
firmware. Une fois cette commande réussie, téléverser l’interface LittleFS sur
le même port.

```powershell
python3 tools/pio.py run --project-dir firmware --target upload --upload-port COM7
python3 tools/pio.py run --project-dir firmware --target uploadfs --upload-port COM7
```

## Installation depuis les distributions officielles

Pour Linux x86_64, une seconde méthode utilise GitHub et PyPI :

```sh
python3 tools/setup_firmware.py --upstream
```

Les sources de PlatformIO et ArduinoJson sont vérifiées par leur SHA de commit.
Les archives du framework, des compilateurs et de mklittlefs sont vérifiées par
les SHA-256 publiés dans [l’index officiel Espressif](https://github.com/espressif/arduino-esp32/blob/gh-pages/package_esp32_index.json)
pour Arduino-ESP32 2.0.17. Les scripts conservent leurs URL et empreintes dans les
manifestes locaux et enregistrent les paquets auprès de PlatformIO.
Les binaires du framework et des compilateurs restent ceux des archives officielles.
SCons et esptool proviennent de PyPI ; des adaptateurs Python locaux permettent
à PlatformIO de les lancer. Cette méthode utilise les connexions réseau déjà
autorisées et garde la vérification TLS active.

Les archives restent dans `.platformio/downloads/` et les sources dans
`.platformio/sources/` ; PlatformIO installe les paquets dans son cache local.
Prévoir plusieurs gigaoctets pour les deux chaînes de compilation. Relancer le
script réutilise les téléchargements dont l’empreinte est correcte.

## Versions et bibliothèques

| Composant | Version |
| --- | --- |
| PlatformIO Core | 6.1.18 |
| Plateforme Espressif32 | 6.12.0 |
| Arduino-ESP32 | 2.0.17 |
| Compilateurs Xtensa ESP32 / ESP32-S3 et RISC-V pour ULP S3 | GCC 8.4.0, esp-2021r2-patch5 |
| ArduinoJson | 7.4.2 |
| SCons, installation upstream | 4.8.1 |
| esptool, installation upstream | 4.9.0 |

WiFi, WebServer, LittleFS et Preferences font partie d’Arduino-ESP32.
La lecture HX711 est dans `firmware/include/Hx711Reader.hpp` et ne nécessite
aucune bibliothèque tierce supplémentaire.

## Compiler

```sh
python3 tools/pio.py run --project-dir firmware --environment esp32dev
python3 tools/pio.py run --project-dir firmware --environment esp32dev --target buildfs
python3 tools/pio.py run --project-dir firmware --environment esp32s3
```

Sans `--environment`, seul le DevKit V4 est compilé. Les fichiers de la station
sont `firmware/.pio/build/esp32dev/firmware.bin` et `littlefs.bin` ; le programme
de vérification est `firmware/.pio/build/esp32s3/firmware.bin`.
Le profil S3 ne constitue pas un portage matériel de la station.

Les commandes de téléversement et les essais sur carte figurent dans
[la notice firmware](../firmware/README.md). Une compilation ne remplace pas
ces essais.
