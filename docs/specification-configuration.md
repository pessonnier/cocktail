# Spécification de l’onglet Configuration

## Accès et test des moteurs

L’onglet **Configuration** remplace **Test moteurs** dans la navigation de l’interface ESP32. Il regroupe **Test moteurs**, **Branchements** et **Sauvegarde et restauration**. L’adresse `#configuration` ouvre l’onglet et les liens `#moteurs` continuent d’y accéder.

Dans **Test moteurs**, la sélection d’une pompe affiche le nom de l’ingrédient, le pilote du montage et les GPIO avec les bornes correspondantes. Le tableau d’état indique la consigne PWM de chaque sortie qui la reçoit. L’utilisateur observe le sens de rotation ou d’écoulement pendant l’essai. La station renseigne la commande envoyée aux broches.

Un appui sur **Avant** ou **Inverse** envoie une impulsion d’une seconde à une seule pompe configurée, après la pause de 50 ms. Le bouton **Arrêter l’essai** désactive le pont du pilote. Le firmware conserve les conditions actuelles de démarrage et d’arrêt de l’essai, dont la file vide et l’absence de dosage, de retour bouteille ou d’étalonnage. La fin de l’impulsion reste gérée par l’ESP32 en cas de perte du Wi-Fi. Une consigne d’essai reste temporaire. [API des tests moteurs](api.md)

## Broches et PWM

| Emplacement | Pilote | Entrées de direction | PWM séparé |
| --- | --- | --- | --- |
| P1 | DRV8871 | GPIO25 → IN1 · GPIO26 → IN2 | — |
| P2 | DRV8871 | GPIO27 → IN1 · GPIO14 → IN2 | — |
| P3 | L298N canal A | GPIO18 → IN1 · GPIO19 → IN2 | GPIO4 → ENA |
| P4 | L298N canal B | GPIO23 → IN3 · GPIO13 → IN4 | GPIO21 → ENB |

Le tableau donne le câblage par défaut. Dans **Branchements des pompes**, chaque pompe peut recevoir son propre pilote et ses GPIO. Pour le L298N, choisir le canal A ou B et la broche d’activation PWM. Le schéma de la pompe sélectionnée affiche les broches en cours de saisie. Les GPIO réservés sont exclus et les doublons sont refusés à l’enregistrement. La station applique le câblage après une écriture NVS réussie, à l’arrêt et file vide. La migration applique les nouvelles valeurs à P3 et P4 si leur câblage était implicite et leur GPIO d’activation est libre. Les profils déjà renseignés et ceux concernés par un conflit sont conservés. [Manifeste matériel](../hardware/wiring.json)

| Pilote | PWM de l’ESP32 en essai | PWM enregistré pour le service | Démarrage de la pompe |
| --- | --- | --- | --- |
| DRV8871 | **1–255** à **20 kHz**, sur 8 bits. **0** arrête la sortie. | **80–255**, soit environ 31–100 % du rapport cyclique. | Valeur minimale à mesurer sur chaque pompe en charge, dans chaque sens. |
| L298N | **1–255** sur `ENA` ou `ENB`, à **20 kHz** sur 8 bits. **0** désactive le canal. | **80–255**, à valider sur le montage en charge. | Valeur minimale à mesurer sur chaque pompe en charge, dans chaque sens. |

Pour le DRV8871, `1` représente environ 0,39 % et `255` représente 100 %. `80` est le seuil de saisie du réglage de service dans l’application. Le seuil de démarrage dépend notamment de la pompe et de son alimentation. L’interface montre la plage de commande et laisse l’utilisateur vérifier le seuil de démarrage avec les essais dans les deux sens. [Montage DRV8871](../hardware/README.md#drivers-drv8871-et-moteurs) · [Fiche TI DRV8871](https://www.ti.com/lit/ds/symlink/drv8871.pdf)

### Illustrations de branchement

![Schémas de branchement du DRV8871 sur P1 et du L298N sur P3](branchements-pilotes.svg)

- **DRV8871**. Le schéma illustre le module de P1. Relier `VM` au +12 V protégé, `GND` à la masse commune de l’alimentation et de l’ESP32, `OUT1` et `OUT2` aux deux fils du moteur. En avant, `IN1` reçoit le PWM et `IN2` est à 0 V. En inverse, `IN1` est à 0 V et `IN2` reçoit le PWM. À l’arrêt, les deux entrées sont à 0 V. [Schéma électrique complet du montage](../hardware/branchements.svg)
- **L298N, canal A**. L’exemple utilise un module à bornes `+12 V`, `+5 V`, `GND` et cavalier de régulateur `5V-EN`. Retirer `5V-EN` avant de raccorder le +5 V régulé externe à la logique. Relier le +12 V protégé à l’alimentation moteur, les masses ensemble et les deux fils de la pompe à `OUT1` et `OUT2`. Utiliser un module doté des diodes de roue libre. Retirer le cavalier `ENA`, relier `GPIO4` à `ENA` pour P3 et ajouter un rappel de 10 kΩ vers `GND` pour garder le canal désactivé au démarrage. `GPIO18` et `GPIO19` sélectionnent le sens via `IN1` et `IN2`. [Fiche ST L298](https://www.st.com/resource/en/datasheet/l298.pdf)

| Commande L298N sur P3 | `IN1` · GPIO18 | `IN2` · GPIO19 | `ENA` · GPIO4 |
| --- | --- | --- | --- |
| Avant | 1 | 0 | PWM |
| Inverse | 0 | 1 | PWM |
| Arrêt | 0 | 0 | 0 |

Le firmware désactive `ENA` ou `ENB` avant de changer de direction, puis applique la commande PWM après la pause de 50 ms. Sur le canal B de P4, les bornes correspondantes sont `IN3`, `IN4`, `ENB`, `OUT3` et `OUT4`. Le schéma de Configuration affiche les noms de bornes associés au canal choisi.

## Recettes sans alcool à ajouter

Ajouter ces trois recettes à la catégorie **Pétillantes**. Réutiliser les ingrédients existants `orange`, `pomme`, `menthe` et `coca-cola`. Les masses s’entendent par verre et le Coca-Cola arrive en dernier.

| Nom | Extension | Jus d’orange | Jus de pomme | Sirop de menthe | Coca-Cola | Total |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Orange Commit | `.java` | 80 g | 55 g | 8 g | 45 g | 188 g |
| Pomme Patch | `.py` | 50 g | 100 g | 10 g | 35 g | 195 g |
| Cola Merge | `.js` | 65 g | 45 g | 6 g | 90 g | 206 g |

Le champ **Description et préparation** mentionne le goût dominant et l’ajout du Coca-Cola en dernier. Sur les machines déjà configurées, intégrer les recettes une seule fois via la révision du catalogue. Conserver les recettes, les bouteilles associées et les réglages existants. Une recette reste consultable et indique les ingrédients à raccorder si le service automatique est indisponible.

## Sauvegarde et restauration de la machine

**Télécharger la sauvegarde** enregistre un fichier JSON UTF-8 nommé `code-cocktails-configuration-AAAA-MM-JJ.json`. Il contient l’instantané persistant lu sur l’ESP32, y compris les ingrédients et leur disponibilité, les affectations aux pompes, les recettes et l’ordre des doses, les catégories, le PWM de service, les débits estimés, le retour bouteille, l’étalonnage et la tolérance de masse. Chaque pompe peut aussi contenir un objet `wiring` avec son pilote et ses GPIO personnalisés. `hardwareRevision` identifie le matériel, ses GPIO disponibles et la fréquence PWM. La file de service, les essais, les mesures en cours et les logs d’exécution sont des données de fonctionnement temporaires.

**Restaurer une sauvegarde** suit trois étapes.

1. **Choisir un fichier.** L’ESP32 vérifie le format et sa version, la compatibilité matérielle, les limites de stockage, les références entre recettes, ingrédients, catégories et pompes, ainsi que l’étalonnage et la tolérance. Les anciennes versions prises en charge utilisent la migration de configuration existante. Toute erreur est affichée avant l’écriture.
2. **Vérifier et confirmer.** L’aperçu présente la date d’export, les pompes et leurs affectations, le nombre de recettes et d’ingrédients, la tolérance et l’étalonnage importés. La configuration complète sera remplacée. Avant de confirmer, l’utilisateur vérifie que l’étalonnage correspond à la balance installée. Une balance différente doit être réétalonnée avant le premier dosage.
3. **Restaurer.** L’ESP32 vérifie de nouveau le fichier, la révision courante et les conditions de repos, avec une file vide et des sorties arrêtées. Il attribue une nouvelle révision locale, écrit dans l’emplacement NVS inactif et relit les données avant de les activer. En cas d’échec, la station conserve la configuration précédente. Après succès, l’interface recharge les réglages et aucun moteur ne démarre. Les succès et les rejets figurent dans **Logs**.

Le téléchargement peut envelopper la réponse existante de `GET /api/config`. Pour la restauration, `POST /api/config/restore/preview` valide sans écriture et renvoie la révision de référence. `POST /api/config/restore` revalide le même fichier et reçoit cette révision via `If-Match`. La limite persistante de 32 768 octets concerne `configuration`. Le corps HTTP impose une limite distincte comprenant l’enveloppe. [Contrat de configuration actuel](api.md) · [Stockage NVS](../firmware/include/PersistentStore.hpp)

### Format JSON proposé

`formatVersion` versionne le fichier de sauvegarde. `configuration.version` versionne le modèle ESP32. `configuration.revision` est la valeur à la date d’export. La restauration attribue la révision suivante de la machine cible. `firmwareVersion` identifie le firmware source et `exportedAt` est l’horodatage UTC fourni à l’export par l’interface. Les horodatages utilisent la précision à la milliseconde. Dans cet exemple, le catalogue est réduit à une recette. `code` porte l’extension et `tag` est conservé dans le fichier pour la compatibilité avec le modèle v3.

```json
{
  "format": "code-cocktails-backup",
  "formatVersion": 1,
  "exportedAt": "2026-12-12T14:00:00.000Z",
  "firmwareVersion": "0.9.9",
  "hardwareRevision": 5,
  "configuration": {
    "version": 3,
    "revision": 42,
    "libraryRevision": 1,
    "massToleranceGrams": 0.2,
    "calibration": {
      "zeroRaw": 8370,
      "countsPerGram": 420,
      "referenceGrams": 200,
      "calibratedAt": "2026-12-12T13:45:00.000Z"
    },
    "pumps": [
      { "number": 1, "pwm": 180, "flowMlMin": 200, "returnToBottle": true },
      { "number": 2, "pwm": 180, "flowMlMin": 200, "returnToBottle": true },
      { "number": 3, "pwm": 180, "flowMlMin": 120, "returnToBottle": true },
      { "number": 4, "pwm": 180, "flowMlMin": 200, "returnToBottle": true }
    ],
    "liquids": {
      "orange": { "name": "Jus d’orange", "group": "Jus", "pump": 1, "inCupboard": false },
      "pomme": { "name": "Jus de pomme", "group": "Jus", "pump": 2, "inCupboard": false },
      "menthe": { "name": "Sirop de menthe", "group": "Sirops", "pump": 3, "inCupboard": false },
      "coca-cola": { "name": "Coca-Cola", "group": "Sodas & eaux", "pump": 4, "inCupboard": false }
    },
    "categories": [{ "id": "fizz", "name": "Pétillantes" }],
    "recipes": [
      {
        "id": "orange-commit",
        "name": "Orange Commit",
        "code": ".java",
        "family": "fizz",
        "description": "Orange dominante et pointe de menthe. Ajouter le Coca-Cola en dernier.",
        "tag": "",
        "color": "orange",
        "illustration": "highball",
        "ingredients": [
          { "liquid": "orange", "grams": 80 },
          { "liquid": "pomme", "grams": 55 },
          { "liquid": "menthe", "grams": 8 },
          { "liquid": "coca-cola", "grams": 45 }
        ]
      }
    ]
  }
}
```

## Critères d’acceptation

- Sur téléphone et sur ordinateur, **Configuration** ouvre les essais, le câblage et les actions de sauvegarde. Les broches des pompes configurées correspondent aux réglages de la station.
- Un changement de pilote, de canal ou de GPIO actualise le schéma de la pompe sélectionnée. L’enregistrement refuse les doublons et les GPIO indisponibles. Le câblage enregistré reste actif après redémarrage.
- À `1` et `255`, chaque essai affiche le PWM sur l’entrée du sens choisi pour le DRV8871 ou sur `ENA` pour le L298N. L’arrêt manuel coupe immédiatement la commande. La fin de l’impulsion coupe la commande, y compris si la connexion est perdue.
- Le schéma du DRV8871 reprend la masse commune et les six bornes du module de P1. Le schéma du L298N montre les alimentations moteur et logique, les trois GPIO du canal A, la masse commune et les deux fils du moteur. Il indique quels cavaliers retirer.
- Les trois nouvelles recettes sont présentes une seule fois. La dose de Coca-Cola est la dernière et la mise à jour conserve les réglages et les créations existants.
- Un export, suivi d’une modification puis d’une restauration et d’un redémarrage, restitue les réglages, les affectations et les recettes sauvegardés. La révision locale avance et les moteurs restent arrêtés.
- Un fichier invalide ou incompatible, un changement concurrent de réglages, un service actif ou une écriture NVS en échec ne modifie pas la configuration courante. L’interface indique le motif et la station le journalise.
