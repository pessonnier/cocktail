# Code & Cocktails

Application web et firmware pour ESP32-DevKitC V4, jusqu’à six pompes 12 V à moteurs
CC, drivers DRV8871 et L298N en PWM, et balance HX711. Interface française, tactile,
sans framework, police distante ou service Internet requis pour fonctionner.

## Utilisation sur l’ESP32

Le firmware sert l’interface et une API sur son point d’accès **Code-Cocktails**,
ouvert sans mot de passe. Après connexion au Wi-Fi, ouvrir `http://192.168.4.1`.
La file et les mesures sont communes aux téléphones et tablettes connectés.
L’interface interroge la station toutes les 250 ms ; les mesures HX711 sont
acquises indépendamment du navigateur. Les boutons de simulation disparaissent.

Les **ingrédients, affectations de pompes, puissances PWM, débits estimés,
catégories, recettes et étalonnage** sont sauvegardés dans la flash NVS de
l’ESP32. Le serveur confirme chaque écriture avant que l’interface annonce un
succès. Deux copies alternées, avec CRC et relecture, permettent de récupérer
la dernière configuration valide. La file de commandes reste en RAM : aucune
préparation ne reprend automatiquement après une coupure de courant.

Voir [le montage](hardware/README.md), [le schéma](hardware/branchements.svg)
et [la compilation / le téléversement](firmware/README.md).

L’outillage s’installe avec `python3 tools/setup_firmware.py`, sous Windows/PowerShell
comme sous Linux. Les commandes PlatformIO passent par `python3 tools/pio.py`. Le DevKit V4 reste
la cible par défaut ; un profil ESP32-S3 séparé vérifie les bibliothèques sans
commander de pompe. Voir [l’installation et les deux profils](docs/compilation.md),
y compris l’installation depuis les archives officielles GitHub et PyPI.

## Carte et réglages

La navigation réunit **La carte**, **La file**, **Live**, **Logs**, **Ingrédients & pompes**,
**Recettes**, **Catégories**, **Balance** et **Test moteurs**. Tous les accès restent visibles sur
téléphone, avec des cibles tactiles de 48 px au minimum.

**Logs** affiche les étapes observées pendant le service, avec leur heure de
réception, et signale les défauts remontés par l’ESP32 ou les pertes de connexion.
Le filtre **Incidents uniquement** isole les anomalies. Le navigateur conserve
les 200 dernières entrées jusqu’au rechargement. Les transitions plus brèves
que l’intervalle entre deux lectures peuvent ne pas apparaître.

- **Live** : grande masse mesurée, cible, pompe en cours, progression et bandeau
  persistant au défilement. En mode matériel, la masse brute verre + liquide est
  également visible. Un circuit animé représente les bouteilles, les moteurs et
  les tuyaux vers un verre commun : rotation et flèches dans le sens du versement
  ou du retour, pauses immobiles, tare du verre capturée affichée en grammes.
  Le sens suit les PWM commandés par l’ESP32 ; la circulation est symbolique.
  Sur téléphone portrait : carte, file, puis live.
- **Catalogue** : quatre recettes originales, **Python Colada** dans
  **Pétillantes** et **32 classiques dans « BdD »**,
  avec recherche, catégories et pagination de six recettes. Les boissons dont
  tous les ingrédients sont raccordés à une pompe passent en premier, avant
  pagination, y compris dans les catégories et la recherche. Les fiches indiquent
  les gestes manuels utiles (glace, shaker, mélange). Les masses sont des bases
  modifiables, pas des conversions certifiées de recettes IBA. Toucher l’image
  d’une recette disponible l’ajoute directement à la file avec le prénom saisi.
  Python Colada associe **10 g de menthe concentrée et 170 g de Coca-Cola** ;
  ces doses sont modifiables dans Recettes.
- **Ingrédients & pompes** : **72 ingrédients liquides** regroupés par famille,
  liste extensible jusqu’à 120. Un seul champ choisit ou crée l’ingrédient,
  sans champ « Nom » séparé. La case **Disponible dans le placard** mémorise le
  stock indépendamment du raccordement. Le formulaire affecte la pompe. La carte
  de chaque pompe donne accès au PWM et au débit estimé dans **Réglages avancés**.
  Affecter un ingrédient à une pompe occupée détache son précédent ingrédient.
- **Pompes** : ajouter ou supprimer des pompes, de zéro à six, avec quatre pompes
  au départ. Le numéro identifie une sortie physique : supprimer P2 ne change
  ni P3, ni P4. Les ingrédients de la pompe supprimée deviennent sans pompe,
  et leur disponibilité dans le placard est conservée. Les sorties P5/P6 sont
  documentées dans le schéma révision 5 ; P6 utilise GPIO16/17 sur WROOM-32.
- **Test moteurs** : choisissez une pompe configurée et un PWM de 1 à 255.
  **Avant · IN1** et **Inverse · IN2** déclenchent un essai d’une seconde.
  Les sorties commandées apparaissent en direct. **Arrêter l’essai** coupe la
  pompe immédiatement. Les réglages de service gardent leur PWM enregistré.
- **Retour bouteille** : option par pompe, activée par défaut et sauvegardée
  avec ses réglages. Après la vérification d’une dose, le moteur s’arrête 50 ms
  puis tourne en sens inverse pendant 10 s en arrière-plan. L’ingrédient suivant
  démarre sans attendre ; la dernière dose vérifiée rend la boisson prête à retirer.
  La boisson suivante peut commencer pendant les retours, après changement de verre.
  Réutiliser une pompe interrompt son retour avec 50 ms de pause entre les sens.
  Le live affiche les retours par pompe et la masse mesurée. Pompe
  réversible requise ; garder la sortie hors du liquide dans le verre.
- **Recettes** : toucher un résultat de recherche pour ajouter l’ingrédient
  et saisir sa masse. **Créer et ajouter** crée un ingrédient absent depuis la
  composition. L’**Aperçu code** suit les changements et **Vérifier la recette**
  contrôle les masses et les raccordements avant l’enregistrement.
  **Dupliquer** ouvre une nouvelle recette avec les différences par rapport
  à l’original. Maximum 16 ingrédients, 500 g par recette et 100 recettes.
  Une recette peut être commandée quand tous ses ingrédients sont raccordés.
- **Illustrations** : **28 dessins vectoriels** de verres et boissons, visibles
  dans [le catalogue graphique](docs/illustrations.svg). Choisir un dessin depuis
  l’éditeur de recette ; l’aperçu reprend la couleur sélectionnée. L’illustration
  est enregistrée avec la recette et réutilisée sur sa fiche. Le catalogue se
  déplie à la demande pour garder le formulaire compact sur téléphone.
  Python Colada possède un dessin noir pétillant aux reflets verts ; les autres
  nouveautés comprennent bubble tea, noix de coco, granité et bol de punch.
- **Catégories** : ajouter, renommer, supprimer une catégorie vide. Maximum 32.
- **Balance** : saisir une référence de **10 à 2 000 g**, valider le plateau vide,
  poser la masse et enregistrer le second point. Retirer la référence avant de
  reprendre le service. Un étalonnage incomplet conserve les coefficients précédents.

Le plateau doit être libre pour changer les réglages. Les commandes déjà passées
conservent leurs recettes et doses ; les ingrédients qu’elles utilisent restent
protégés contre une suppression.

Les textes affichés dans l’application décrivent les actions et l’état du bar.
Les informations de développement et les consignes de maintenance restent dans
la documentation du projet.

## Démonstration sans matériel

Avec Python 3, depuis ce répertoire :

```sh
npm start
```

Ouvrir `http://localhost:3000` sur cette machine. Une page statique sans API utilise
le simulateur. Alex et Camille occupent les deux premières places. Ajouter une
commande, cliquer sur **Poser un verre**, attendre environ six secondes, puis
**Retirer le verre**. Un retrait en cours de dosage abandonne la commande et
fait avancer la file. Le suivant doit poser un verre vide. Le dosage réel
n’est pas accéléré.

```sh
npm run export
```

`dist/cocktail-demo.html` est autonome et utilisable hors ligne. Cette démonstration
reste en mode démo lorsqu’elle est affichée par un serveur ou intégrée dans une
page : elle ne recherche pas de station ESP32 sur le site qui l’héberge. Son
catalogue s’affiche aussi lorsque les requêtes réseau sont indisponibles.
La démonstration conserve ses réglages dans le navigateur ; elle n’écrit pas dans
un ESP32.
Les réglages v1/v2 sont migrés en conservant les recettes existantes et en ajoutant
la bibliothèque BdD si nécessaire. Les migrations v2/v3 conservent les pompes,
les doses et l’étalonnage ; les nouvelles disponibilités sont décochées et
les recettes reçoivent une illustration par défaut. La révision de bibliothèque 1
ajoute Python Colada et ses ingrédients une seule fois, en conservant les réglages
et en réutilisant les ingrédients homonymes. Une suppression ultérieure de la
recette reste respectée. Les modifications de la démonstration ne sont pas un import
automatique vers le matériel. L’ESP32 possède son propre catalogue persistant.

## Vérification

Node.js 24 et Python 3 sont utilisés pour les outils ; l’application reste du
HTML/CSS/JavaScript sans dépendance d’exécution.

```sh
npm test
npm run test:firmware
npm run prepare:firmware
python3 tools/prepare_firmware.py --check
npm run export
```

Le test natif requiert `g++`. Pour tester aussi la validation JSON C++ avec la
bibliothèque ArduinoJson réelle, installer les dépendances PlatformIO ou fournir
`ARDUINOJSON_DIR=/chemin/ArduinoJson` à la commande.

Pour les parcours d’interface dans un DOM simulé, sans navigateur ni matériel :

```sh
npm ci
npm run test:ui
```

Ces vérifications ne remplacent ni un contrôle visuel sur les appareils cibles,
ni les essais de câblage, les mesures électriques et le dosage sur le montage.
La compilation ESP32 se fait séparément avec PlatformIO, voir `firmware/README.md`.

La vérification complète du code et des séquences est également disponible :

```sh
python3 -m pip install -r tools/requirements-quality.txt
npm run check
```

Les conventions et les commandes de formatage sont décrites dans
[le guide de contribution](CONTRIBUTING.md). Le [rapport de validation des retours](docs/validation-retours.md)
détaille les changements de verre, les chevauchements et les défauts simulés.

## Sources

```text
web/                 Interface, catalogue, modèle de configuration, API et simulateur
firmware/            Projet PlatformIO, contrôle autonome et stockage NVS
hardware/wiring.json Référence unique des broches et du montage
hardware/            Schéma généré et notice ATX / moteurs / balance
tests/               Tests JavaScript et contrôle C++ natif
tools/               Export HTML, préparation firmware / schéma et vérifications
docs/                Architecture et contrat HTTP
```

Le générateur `tools/prepare_firmware.py` copie les sources web dans LittleFS,
prépare le catalogue initial du firmware et régénère les broches, le schéma
et le catalogue graphique.
Ne pas modifier à la main les fichiers signalés comme générés. Les mises à jour
du catalogue initial ne remplacent pas une configuration NVS déjà enregistrée ;
les ajouts ciblés passent par une migration versionnée de la bibliothèque.
