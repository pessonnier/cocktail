# Firmware ESP32-DevKitC V4

Voir [la préparation de l’environnement](../docs/compilation.md) pour installer
PlatformIO et les dépendances, compiler les deux profils et connaître la portée
du profil ESP32-S3 de réserve. Le DevKit V4 reste la cible par défaut.

Cible : ESP32-WROOM-32, 4 Mo de flash ; PlatformIO `esp32dev`, plateforme
`espressif32@6.12.0` et Arduino-ESP32 2.0.17, ArduinoJson 7.4.2.
Les dépendances sont épinglées ; cette version utilise l’API LEDC d’Arduino 2.x.
Le DRV8871 reçoit le PWM sur IN1 au dosage et sur IN2 au retour, avec l’autre
entrée basse. Le L298N reçoit le PWM sur ENA ou ENB, avec les entrées de sens
fixes pendant la rotation. Le schéma de configuration est v3. Le montage initial
utilise deux DRV8871 pour P1 et P2 et un L298N pour P3 et P4. Les emplacements
P5 et P6 dépendent des GPIO libres. Les numéros de pompe restent stables.
[Brochage et schéma](../hardware/broches.md)

La configuration d’usine affecte P1 au jus de pomme, P2 au jus d’orange, P3 au
sirop de menthe et P4 au Coca-Cola. Le canal A du L298N utilise GPIO21 pour ENA
et le canal B utilise GPIO22 pour ENB. Le catalogue contient Jus Fusion,
Pomme Script, Orange Cola, Cola Mint et Cola Merge. Sur une carte configurée,
la migration remplace une seule fois les quatre affectations d’origine si la
station utilise encore exactement P1 orange, P2 grenadine, P3 tonic et P4
citron. Les affectations personnalisées, le câblage explicite et l’étalonnage
sont conservés. Vérifier les réglages avant d’alimenter les moteurs.

## Compiler et téléverser

Après l’installation des outils, débrancher le +5 V ATX de la carte avant de
connecter l’USB. Exécuter les commandes depuis la racine du projet.
Sous Windows, suivre la procédure de détection du port `COM` et d’installation
du pilote CP210x si nécessaire.
[Détecter le port USB sous Windows](../docs/compilation.md#détecter-le-port-usb-sous-windows)

```sh
python3 tools/prepare_firmware.py
python3 tools/pio.py run --project-dir firmware
python3 tools/pio.py run --project-dir firmware --target buildfs
python3 tools/pio.py device list
python3 tools/pio.py run --project-dir firmware --target upload
python3 tools/pio.py run --project-dir firmware --target uploadfs
python3 tools/pio.py device monitor --baud 115200
```

`upload` téléverse le programme ; `uploadfs` téléverse l’interface LittleFS.
Si la détection automatique échoue ou si plusieurs ports série existent, ajouter
`--upload-port /dev/ttyUSB0` (ou le port COM approprié) aux commandes `upload`
et `uploadfs`.
Aucun téléversement vers une carte physique n’a été réalisé dans cet environnement.

Le script de précompilation régénère les broches, le schéma et les fichiers web.
Ne pas modifier `data/`, `include/HardwarePins.hpp` ou `include/DefaultConfig.hpp`
à la main. Le fichier `partitions.csv` réserve 128 Ko à NVS et 832 Ko à LittleFS.
**Le premier passage depuis un firmware ayant une autre table de partitions
nécessite un effacement de flash** : sauvegarder toute donnée préexistante avant
de lancer volontairement `pio run --project-dir firmware --target erase`.
Un simple `uploadfs` ne doit pas servir de commande de réinitialisation NVS.
Le script `flash_layout.py` lit dans `partitions.csv` les deux adresses utilisées
au téléversement. L’image d’initialisation OTA va à `0x29000` et le firmware à
`0x30000` dans `app0`. Les deux adresses se trouvent après la partition NVS.

Pour vérifier le démarrage avec la carte seule, l’alimenter par USB et ouvrir le
moniteur série à 115200 bauds. Après le journal de démarrage, le firmware doit
afficher `Wi-Fi : Code-Cocktails` et `Interface : http://192.168.4.1`. Une balance
absente empêche le service, mais la carte doit rester démarrée.

Si `rst:0x3 (SW_RESET)` et les lignes du chargeur d’amorçage se répètent,
récupérer la dernière version de la branche `work`, fermer le moniteur et
relancer `upload` avec le port de la carte. Vérifier que la commande se termine
par `SUCCESS` avant de rouvrir le moniteur. Si la boucle persiste, conserver la
fin du journal de téléversement et les lignes série qui précèdent un redémarrage.

## Mise à jour depuis la version précédente

Téléverser le firmware et LittleFS ensemble, en conservant la même table de
partitions et la NVS. Le firmware retrouve les anciens slots `cocktails-v2`,
migre le contenu vers le schéma v3 et sauvegarde dans le slot alternatif avant
le service. Les recettes, affectations et l’étalonnage sont conservés. La révision
de bibliothèque 1 ajoute Python Colada, la menthe concentrée et le Coca-Cola aux
catalogues antérieurs disposant de la place nécessaire. Ne pas
lancer `erase` pour cette mise à jour : cela effacerait les réglages.
Une configuration déjà présente mais illisible bloque le service au lieu d’être
écrasée par les valeurs d’usine. Les essais de migration et de CRC utilisent
le vrai `PersistentStore` avec une implémentation NVS simulée sur ordinateur.

## Premier démarrage

1. Vérifier le montage, laisser les moteurs hors tension et fermer le contact
   auxiliaire NC de l’arrêt d’urgence.
2. Alimenter la carte, se connecter au Wi-Fi **Code-Cocktails**, sans mot de passe,
   et ouvrir `http://192.168.4.1`. La file est initialement vide.
   L’affiche de connexion pour téléphone contient les QR codes du Wi-Fi et de la
   carte. [PDF A4 à imprimer](../docs/affiches/affiche-wifi-code-cocktails-a4.pdf) ·
   [PNG à partager](../docs/affiches/affiche-wifi-code-cocktails.png)
3. Dans **Balance**, lancer l’étalonnage avec une masse de référence connue.
   Le démarrage coupe les pompes. Capturer le zéro sur plateau vide, poser la
   référence, la capturer une fois stable, puis la retirer avant d’enregistrer.
   **Annuler l’étalonnage** est disponible à chaque étape et conserve
   l’étalonnage précédent, même si le HX711 ne répond plus. Si la station exige
   un réarmement, vérifier la balance, libérer le plateau et réarmer depuis
   **Live**. Les captures, refus et problèmes de signal sont visibles dans
   **Logs**. La tolérance se règle dans **Balance** (0,2 g par défaut) et reste
   enregistrée après redémarrage.
4. Dans **Ingrédients & pompes**, choisir les ingrédients réellement raccordés,
   commencer avec une puissance adaptée aux moteurs, et vérifier les réservoirs.
5. Tester une petite recette avec de l’eau et un verre vide. Le firmware détecte
   le verre lorsque les mesures restent dans la plage de 20 à 500 g, marge de
   tolérance déduite, pendant au moins une seconde et que l’écart entre les
   dernières mesures est inférieur à la tolérance. Il prend
   la masse stable du verre comme tare et la soustrait à la masse brute pour
   mesurer le liquide versé. Le dosage démarre si une commande est en attente.
6. Tester l’arrêt d’urgence, le retrait du verre, une balance débranchée et
   l’absence de débit. Retirer / vider le verre avant de réarmer après une faute.
7. Éteindre avec S1, rallumer et vérifier que recettes, ingrédients, catégories,
   affectations et étalonnage sont revenus. La file ne doit pas être restaurée.

### Si la page ne s’affiche pas

Rester connecté à **Code-Cocktails** si le système signale l’absence d’Internet.
Après avoir rejoint le réseau, saisir `http://192.168.4.1/` dans la barre
d’adresse du navigateur.

Sur Windows, vérifier la réponse de la station et celle de sa page depuis
PowerShell.

```powershell
curl.exe --noproxy 192.168.4.1 -i --max-time 8 http://192.168.4.1/api/info
curl.exe --noproxy 192.168.4.1 -i --max-time 8 http://192.168.4.1/
```

- Si `/api/info` renvoie `200 OK` et `code-cocktails-esp32`, la liaison HTTP avec
  l’ESP32 fonctionne. Si `/` affiche « Fichier absent », téléverser l’interface
  LittleFS. Fermer le moniteur série et remplacer `COM7` par le port de la carte.

  ```powershell
  python3 tools/pio.py run --project-dir firmware --target uploadfs --upload-port COM7
  ```

- Si les deux URL renvoient `200 OK`, recharger la page avec `Ctrl+F5`.
- Si `/api/info` ne répond pas, vérifier que le PC est encore connecté à
  **Code-Cocktails**, puis relancer le test.

`request handler not found` peut apparaître pendant le service normal des
fichiers web. Le serveur Arduino journalise ce message avant d’appeler le
gestionnaire qui sert la page. `Connection reset by peer` indique que le client
a interrompu la connexion. Les réponses HTTP ci-dessus permettent de savoir si
la station et sa page sont accessibles.

#### Si la page fonctionne sur PC mais pas sur Android

1. Couper temporairement les données mobiles, puis vérifier que le téléphone
   est bien connecté à **Code-Cocktails**. Si Android demande de confirmer la
   connexion à ce réseau sans Internet, choisir de rester connecté.
2. Saisir `http://192.168.4.1/api/info` dans Firefox, avec `http://` au début.
   Si la réponse contient `code-cocktails-esp32`, ouvrir `http://192.168.4.1/`.
3. En cas de délai dépassé, regarder l’adresse IP du téléphone dans les détails
   du réseau Wi-Fi. Elle doit être de la forme `192.168.4.x`. Si elle est absente
   ou dans une autre plage, oublier **Code-Cocktails** et se reconnecter pour
   renouveler l’adresse.
4. Si l’adresse IP est correcte, essayer `/api/info` dans Chrome. Si Chrome
   affiche la réponse, vérifier si Firefox force HTTPS pour cette adresse locale.

Tout client connecté au réseau ouvert peut consulter et modifier la station.
L’ESP32 crée son réseau local ; il ne fournit pas de connexion Internet.

## Pilotage et stockage

La tâche `dosage`, prioritaire et indépendante du serveur web, lit le HX711,
contrôle la présence du verre et autorise un seul versement PWM en parallèle des retours indépendants. Elle coupe les
sorties sur perte de mesure >500 ms, baisse de poids >8 g, masse excessive,
absence de progression >5 s, durée maximale ou arrêt d’urgence. La mise au point
mécanique doit confirmer les seuils et le ralentissement final.

Une baisse de poids ambiguë coupe le versement et attend jusqu’à cinq secondes
si le verre est toujours détecté. Un dépassement de la cible d’un ingrédient
est inscrit dans **Logs** une fois la dose stable. La limite de masse totale sur
le plateau reste active.

Après une absence de débit ou un poids instable, **Live → Reprendre le dosage**
conserve la tare et la quantité déjà versée si le même verre est resté en place
et que la mesure est stable. Pour repartir du premier ingrédient, retirez et
videz le verre puis choisissez **Recommencer avec un verre vide**.

Dans **Manuel**, libérez la file et posez un verre vide. Après la tare, utilisez
**+1 g**, **+5 g** ou **+20 g** sur la ligne de l’ingrédient. Un appui sur la
bouteille ou la pompe dans le schéma demande 1 g. Le bouton **−** de la pompe
active termine le versement avant la cible. Le direct affiche le cumul mesuré
par ingrédient. Une fois les pompes arrêtées, **Enregistrer le cocktail** copie
les masses mesurées au dixième de gramme dans une recette. Le total de liquide
prévu est limité à 500 g.

Près de la cible, la pompe s’arrête le temps de vérifier la masse. Après au moins
une seconde d’arrêt, la dose est évaluée sur la moyenne des mesures dont l’écart
maximum est inférieur à la tolérance configurée. Sans mesure stable au bout de cinq secondes,
la station signale un défaut.

L’option `returnToBottle` est activée par défaut. Après validation de la dose,
`PumpReturnControl` coupe les sorties 50 ms puis autorise le sens inverse pendant
10 s au PWM configuré, en arrière-plan, sans phase `returning`.
L’annulation du cocktail en tête quand la station affiche **Verre attendu**
lance un retour de 10 s pour toutes les pompes configurées, après la même pause.
Il s’applique aussi aux pompes dont le retour après dose est désactivé.
Le prochain dosage attend l’arrêt de toutes les pompes. Les commandes suivantes
peuvent être retirées de la file sans modifier les sorties.
La balance reste surveillée : perte de mesure et
arrêt d’urgence interrompent tous les retours et verrouillent la station.
Pendant le dosage, un poids à moins de 5 g du zéro coupe les pompes et les
retours. Si des échantillons espacés d’au moins 100 ms confirment un plateau
vide, la commande est abandonnée, enregistrée dans **Logs** et retirée de la
file. La suivante attend un verre vide et stable. Une mesure qui remonte avant
la confirmation verrouille le dosage jusqu’au réarmement. Le retrait d’une
boisson prête valide la commande et laisse les retours se terminer. La dose suivante démarre
sans attendre un autre retour ; si sa pompe est concernée, elle interrompt ce
retour avec 50 ms de pause avant inversion. Les retours seuls n’exigent pas de
verre, mais tout nouveau versement exige la présence d’un verre stable après
retrait du précédent. Configuration et étalonnage attendent la fin des retours.
Un redémarrage ne reprend jamais un retour interrompu. La configuration NVS
existante est complétée avec l’option activée si elle est absente, sans modifier les doses ni la
calibration. Les conditions mécaniques sont décrites dans la notice de montage.
Au dosage suivant avec cette option, l’amorçage dispose de 15 s avant l’arrivée
du liquide ; il utilise le PWM réglé, puis le ralentissement final reprend.
Dès le premier gain de poids confirmé, le contrôle d’absence de progression
revient à 5 s. La surveillance du capteur et de l’arrêt d’urgence reste continue.

Le contrôle `DoseControl.hpp` est testé sur ordinateur. La lecture HX711 réalise
25 impulsions bornées et protège l’horloge des interruptions trop longues.
Le firmware ne force pas la masse affichée à la consigne : le live reste mesuré.

Le contrat HTTP est dans [docs/api.md](../docs/api.md). Les configurations sont
validées côté ESP32, écrites dans le slot NVS inactif, contrôlées par CRC et relues.
La révision évite qu’un client écrase silencieusement les modifications d’un autre.
Une écriture refusée conserve les anciens réglages et retourne une erreur à l’UI.
Aucun échantillon de poids ni progression de dosage n’est écrit en flash.

Le catalogue initial n’est utilisé qu’en absence de configuration NVS valide.
Pour modifier une station existante, utiliser les onglets **Ingrédients & pompes**,
**Recettes** ou **Catégories**. Modifier `recipes.js` et reflasher ne remplace pas ses
réglages déjà mémorisés ; les ajouts de bibliothèque sont migrés séparément avec
leur propre révision, sans être réintroduits après une suppression volontaire.

## Vérifications disponibles

```sh
npm test
ARDUINOJSON_DIR=/chemin/ArduinoJson npm run test:firmware
npm ci
npm run test:ui
```

Les tests C++ natifs compilent les vrais contrôles de dosage, le format CRC et,
si la dépendance est disponible, la validation ArduinoJson. Ils ne compilent pas
les pilotes ESP32. Le test d’interface utilise un DOM et une API simulés ; il ne
valide pas une écriture physique en flash. Le workflow CI compile séparément le
firmware et LittleFS avec PlatformIO, puis le programme de vérification S3.

Une compilation réussie ne valide pas le câblage, les seuils de dosage ou le
fonctionnement du capteur sur une carte physique. Effectuer les essais matériels
ci-dessus après téléversement.
