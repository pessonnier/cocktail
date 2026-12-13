# Montage — ESP32, ATX, DRV8871, L298N et HX711

![Schéma des branchements](branchements.svg)

Le [schéma SVG](branchements.svg) est zoomable. [Broches détaillées](broches.md).
Le [détail de l’interrupteur ATX](interrupteur-atx.svg) montre la prise et ses alvéoles.
Le montage retenu est un ESP32-DevKitC V4 avec module ESP32-WROOM-32 et flash 4 Mo.
Les GPIO choisis évitent la flash et les broches de démarrage. P1 et P2 utilisent
chacune un DRV8871. P3 et P4 utilisent les canaux A et B d’un même L298N.
P5 et P6 sont optionnelles et utilisent les GPIO encore disponibles. GPIO16 et
GPIO17 sont utilisables sur le module WROOM-32.
L’ajout/suppression dans l’administration active ou retire une pompe sans
changer le numéro ni le câblage des autres sorties.

## Alimentation ATX et interrupteur S1

Utiliser les sorties basse tension du faisceau ATX, sans ouvrir l’alimentation.

1. Installer un interrupteur **maintenu** S1 entre **PS_ON et COM** : fermé,
   l’alimentation produit ses rails principaux ; ouvert, elle les coupe.
   Sur le connecteur ATX **24 broches**, PS_ON est la broche 16, habituellement
   verte ; une masse COM voisine est la broche 17, habituellement noire.
   Vérifier le brochage du connecteur, pas uniquement la couleur des fils.
   Le connecteur modulaire côté bloc d’alimentation n’a pas un brochage universel.
2. Sortie **+12 V** (jaune habituel) via l’arrêt matériel et les fusibles vers
   **VM** sur les DRV8871 et **+12 V** sur le L298N. Brancher chaque moteur aux
   sorties de son canal.
3. Sortie **+5 V principale** (rouge habituel), via F-ESP 1 A, vers la broche **5V**
   de la DevKitC. Ne pas utiliser le violet +5VSB pour ce branchement.
4. Relier les **COM / GND** de l’ATX, des drivers, de l’ESP32 et du HX711.
   Faire revenir les courants moteurs directement vers l’ATX, pas à travers
   la carte ESP32 ou le câble de la cellule de charge.

S1 commute un signal logique de l’ATX ; le courant des moteurs ne passe pas par
ce petit interrupteur. L’interrupteur arrière du bloc doit être sur **I** pour
que S1 puisse commander les rails principaux. Quand S1 est ouvert, le +5VSB
violet reste présent tant que le secteur est branché ; S1 ne coupe pas le secteur.
Voir le [guide Intel, signal PS_ON#](https://www.intel.com/content/dam/www/public/us/en/documents/design-guides/resellers-power-supply-design-guide-changes.pdf).

### Repérage sur la prise côté carte mère

![Branchement de S1 sur la prise ATX 24 broches](interrupteur-atx.svg)

Alimentation débranchée du secteur, prendre le gros connecteur **24 broches**
du faisceau, ou le **20+4 assemblé**. Regarder la **face des alvéoles**, avec
le **clip de verrouillage en haut** ; les fils partent derrière le connecteur.
Sur la rangée supérieure, du côté du clip, compter depuis la gauche :

| Position dans cette vue | Broche ATX | Signal | Raccordement |
| --- | --- | --- | --- |
| 4e alvéole | 16 | PS_ON#, vert habituel | Une borne de S1 |
| 5e alvéole | 17 | COM, noir habituel | L’autre borne de S1 |

Employer un interrupteur simple à **deux bornes et deux positions stables ON/OFF**.
L’ordre des deux bornes de ce contact n’a pas d’importance. Pour un montage durable,
utiliser une rallonge ou un adaptateur ATX avec raccordements isolés. Le repérage
reste basé sur les numéros même si tous les fils sont noirs.
Ce dessin concerne le connecteur côté carte mère ; les prises modulaires côté
bloc d’alimentation dépendent du fabricant.
Repère confirmé par [Corsair](https://www.corsair.com/us/en/explorer/diy-builder/power-supply-units/how-to-test-a-psu-power-supply-unit/)
et [NZXT](https://nzxt.com/en-intl/blogs/news/psu-paperclip-test).

Le débit de 200 ml/min ne permet pas de déduire le courant.
Les fusibles F1…F6, la section des fils, le contact d’arrêt 12 V et le réglage de
courant des drivers restent à dimensionner selon le courant nominal/de blocage
réel de chaque pompe. Une ATX peut fournir un courant de court-circuit élevé.

**Programmation USB : débrancher le +5 V ATX de la broche 5V avant de connecter
l’USB.** Conserver la masse commune. L’USB peut alors alimenter l’ESP32 pour les
essais ; le 12 V peut être laissé coupé. La DevKitC prévoit des modes
électriquement exclusifs d’alimentation USB, 5V ou 3V3.

Sources : [brochage / alimentation DevKitC V4](https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32/esp32-devkitc/user_guide.html),
[repérage ATX 16/17 par Corsair](https://help.corsair.com/hc/en-us/articles/360025085372-PSU-How-to-test-a-PSU-Power-Supply-Unit).

## Drivers DRV8871 et moteurs

Les schémas de ce dossier décrivent le montage par défaut. Dans l’application,
**Configuration** indique pour chaque pompe le pilote choisi et les GPIO de
la station. Le schéma de la pompe sélectionnée suit l’affectation en cours de
saisie. Le manifeste matériel donne les paires par défaut et la liste des GPIO
utilisables sur l’ESP32-WROOM-32. [Manifeste](wiring.json)

Couper l’alimentation avant de brancher. Pour chaque driver, relier VM au 12 V
protégé, GND au COM commun de l’ESP32 et les deux fils du moteur à OUT1 et OUT2.
Relier IN1 et IN2 aux deux GPIO de la pompe. Pour P1, relier GPIO25 à IN1 et
GPIO26 à IN2. Les GPIO fournissent la commande à 3,3 V. Les autres paires
figurent dans [broches.md](broches.md).

| Action | IN1 | IN2 |
| --- | --- | --- |
| Verser vers le verre | PWM 20 kHz | 0 V |
| Retour vers la bouteille | 0 V | PWM 20 kHz |
| Arrêt | 0 V | 0 V |

Si la pompe refoule vers la bouteille pendant le dosage, couper l’alimentation
et permuter les deux fils du moteur sur OUT1 et OUT2.
Le firmware utilise deux canaux LEDC par pompe (12 au total sur WROOM-32) et
autorise un seul versement à la fois, avec les retours des autres pompes en parallèle. Une pause de 50 ms, entrées à zéro,
sépare les deux sens.
Un arrêt met IN1 = IN2 = 0, ce qui laisse les sorties à haute impédance ; il ne
supprime pas instantanément les gouttes résiduelles dans les tuyaux.

L’option **Retour bouteille après chaque dose · 10 s** s’active séparément pour
chaque pompe dans **Ingrédients & pompes**. Elle nécessite une pompe capable de
refouler en sens inverse, par exemple une pompe péristaltique réversible ; inverser
un moteur ne garantit pas que toute pompe inverse son débit. La sortie du tuyau
doit rester au-dessus du liquide dans le verre pour éviter d’aspirer la boisson
vers la bouteille. Le retour s’effectue à la puissance PWM réglée pour la pompe.
Le retour ne retarde ni l’ingrédient suivant ni le retrait de la boisson prête.
Une nouvelle dose sur la même pompe interrompt son retour et attend seulement
la pause de direction de 50 ms. Les retours continuent sans verre ; aucun
versement ne démarre avant la détection et la stabilisation du nouveau verre.
Dimensionner le rail 12 V, la distribution et leurs protections pour les moteurs
susceptibles de fonctionner ensemble (jusqu’aux six pompes), avec leurs courants
de démarrage et de blocage. Le courant de ces moteurs reste à mesurer.

Vérifier sur le montage que 10 s conviennent à la longueur du tuyau et que la
pompe supporte cette phase ; l’option reste désactivée sur les réglages existants.

Ajouter près de chaque driver 100 nF et au moins 100 µF entre VM et GND,
avec une tenue en tension adaptée au 12 V et à ses transitoires. Ajouter des
rappels 10 kΩ de IN1/IN2 à GND pour garder les moteurs arrêtés au démarrage.
Séparer les câbles moteurs de ceux de la balance. Ne pas ajouter de diode simple
en parallèle du moteur : le pont en H gère les chemins de recirculation.

Le DRV8871 accepte le 12 V et des commandes logiques 3,3 V. Ses 3,6 A sont une
valeur de crête, pas un courant permanent garanti par n’importe quel module.
Contrôler la dissipation et la résistance ILIM déjà présente sur le module.
À titre de calcul seulement, 32 kΩ fixe environ 2 A ; ce n’est pas un réglage
recommandé sans connaître le moteur. Voir [la fiche TI](https://www.ti.com/lit/ds/symlink/drv8871.pdf).

Pour un arrêt matériel, le schéma prévoit un bouton à **deux contacts NC** :
un contact de puissance coupe la distribution +12 V des moteurs ; un contact
auxiliaire relie GPIO34 à GND. Une résistance externe 10 kΩ relie GPIO34 à 3V3.
Un contact ouvert ou un fil coupé bloque le firmware. GPIO34 n’a pas de rappel
interne utilisable. Ne pas injecter le 12 V sur ce contact logique.

## Driver L298N pour P3 et P4

| Pompe | Canal | Entrées de direction | PWM | Sorties moteur |
| --- | --- | --- | --- | --- |
| P3 | A | GPIO18 → IN1 · GPIO19 → IN2 | GPIO4 → ENA | OUT1 et OUT2 |
| P4 | B | GPIO23 → IN3 · GPIO13 → IN4 | GPIO21 → ENB | OUT3 et OUT4 |

Retirer les cavaliers `ENA` et `ENB` avant de connecter les GPIO. Relier chaque
entrée `EN` à la masse par 10 kΩ pour maintenir le canal désactivé au démarrage.
Sur les modules avec cavalier de régulateur `5V-EN`, retirer ce cavalier pour
alimenter la logique par la borne +5 V externe. Relier les masses de l’ESP32,
du module et des alimentations.

Au premier démarrage sur la nouvelle version, chaque pompe P3 ou P4 qui utilisait
le câblage implicite bascule vers son canal L298N si son GPIO d’activation est
libre. Un câblage configuré explicitement est conservé. Si GPIO21 est déjà
utilisé, par exemple par une P5 existante, P4 garde ses deux broches et son profil
DRV8871. Le câblage affiché dans **Configuration** reflète le réglage de la station.

## Mesure du poids avec HX711

**Oui : le HX711 convient**, associé à une **cellule de charge à pont complet**.
Ce n’est pas un capteur de poids à lui seul. Une cellule 5 kg est un choix de
départ pour supporter plateau, verre et liquide ; la précision utile dépend de
la mécanique, du bruit et de l’étalonnage, pas seulement des 24 bits annoncés.

- Module HX711 compatible **3,3 V** : VCC et, s’il est séparé, VDD à 3V3 ; GND à COM.
  Ne pas envoyer un DOUT 5 V sur l’ESP32.
- DOUT / DT → GPIO32 ; PD_SCK / SCK → GPIO33.
- Cellule : excitation vers E+/E−, signal différentiel vers A+/A−. Les couleurs
  des quatre fils dépendent du fabricant de la cellule.
- RATE bas → 10 mesures/s. Le firmware lit le canal A, gain 128, sans attente
  bloquante. Les modules qui exposent RATE peuvent aussi proposer 80 mesures/s,
  avec un compromis de bruit ; cette version utilise 10 mesures/s.
- Fixer un côté de la cellule au bâti, l’autre au plateau. Éviter les contacts
  latéraux, les tuyaux qui appuient sur le verre et les vibrations des pompes.

À 200 ml/min, le débit volumique est environ 3,33 ml/s. Pour un liquide proche de
l’eau, cela représente environ 0,33 g par mesure à 10 Hz. Le firmware ralentit
les derniers grammes, arrête puis attend une seconde avant le liquide suivant.
Il faut mesurer et ajuster l’inertie, le débit et la précision sur le montage réel.
Les volumes ne sont pas convertis en grammes en supposant une densité universelle.
Vérifier la compatibilité des pompes et tuyaux avec le contact alimentaire,
l’alcool, les produits visqueux et les boissons gazeuses avant de les raccorder.

L’étalonnage capture le plateau vide puis une référence configurable de 10 à
2 000 g. Les deux points déterminent l’offset et le facteur, même si la polarité
A+/A− est inversée. Pour chaque commande, la masse stable du verre est ensuite
tarée séparément. Le HX711 ne sait pas distinguer un verre vide d’un verre déjà
partiellement rempli : poser un verre vide et le vider après une interruption.

Source : [fiche AVIA du HX711](https://cdn.sparkfun.com/datasheets/Sensors/ForceFlex/hx711_english.pdf).

## Maintenir le schéma

Modifier `hardware/wiring.json`, incrémenter sa révision, puis exécuter :

```sh
python3 tools/prepare_firmware.py
python3 tools/prepare_firmware.py --check
```

Les GPIO du firmware, le SVG et le tableau sont régénérés ensemble. Mettre aussi
à jour cette notice si les composants, tensions ou l’alimentation changent.
Le PNG fourni est un aperçu ; le SVG généré reste la référence du dessin.
