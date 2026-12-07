# Architecture

## Deux modes, une interface

`web/` est servi directement par l’ESP32 depuis LittleFS. `api.js` reconnaît
`/api/info`, charge la configuration NVS et utilise `RemoteDispenser` pour la
file commune et les commandes. Une erreur de connexion n’active jamais le
simulateur à la place du matériel. Un serveur statique répondant 404 à cette
route, ou le fichier HTML autonome, utilise uniquement le simulateur local.
L’export autonome porte un marqueur de mode démo sur sa racine HTML : aucune
découverte `/api/info` n’est effectuée, même lorsqu’il est hébergé en HTTP ou
HTTPS. Le serveur qui affiche une démo ne peut donc pas bloquer son catalogue
avec un refus d’accès ou une réponse non JSON. L’interface servie par l’ESP32
conserve la découverte et les échanges réels, sans ce marqueur.

L’interface conserve le live dans les deux modes. Sur téléphone : choix, file,
puis station ; un bandeau de masse accompagne le défilement. Les catégories,
la recherche et la pagination évitent un défilement de dizaines de fiches.
Les ingrédients sont choisis dans une liste et ajoutés à la composition.

## Configuration v3

`BarConfiguration` valide le modèle côté web. Le firmware valide le même schéma
avec ArduinoJson avant chaque écriture. Il contient :

- `liquids` : ingrédients, noms, familles, indicateur booléen `inCupboard` et pompe optionnelle ;
- `pumps` : de zéro à six pompes, avec un `number` physique stable, PWM et débit estimé ;
- `returnToBottle` dans chaque pompe : option booléenne de retour après chaque dose ;
- `categories` : catégories de recettes, dont BdD ;
- `recipes` : identité, présentation, illustration choisie, catégorie et doses en grammes ;
- `calibration` : zéro brut, facteur signé, référence en grammes et date ;
- `revision` : compteur des écritures confirmées par la station.
- `libraryRevision` : révision des ajouts de contenu déjà appliqués.

Les limites sont 120 ingrédients, 100 recettes, 32 catégories, 16 ingrédients
et 500 g par recette. L’API limite aussi un instantané JSON à 32 Ko.
La liste de 72 ingrédients est extensible ; elle ne prétend pas épuiser toutes
les boissons existantes. Les 32 classiques sont des bases liquides à adapter.
Les solides, garnitures et opérations au shaker ne sont pas automatisés.

Le serveur bloque les réglages pendant qu’un verre est sur le plateau ou pendant
l’étalonnage. Une commande garde une copie de sa recette. Supprimer une recette
ne change pas une commande en attente ; supprimer un ingrédient encore utilisé
par une recette ou une commande est refusé. Affecter un ingrédient à une pompe
met son précédent ingrédient en réserve, en une écriture.

## Illustrations et sorties physiques

`illustrations.js` définit les 28 dessins et leurs identifiants. Le même rendu SVG
est utilisé dans le sélecteur, l’aperçu et les fiches. Le catalogue SVG de documentation
et les identifiants autorisés du firmware sont générés depuis cette source.
Les dessins n’exigent aucun téléchargement ; les couleurs viennent de la recette,
avec une palette propre aux illustrations comme le cola noir à la menthe.
La navigation principale donne aussi accès aux quatre panneaux de réglages.
Le bouton d’illustration d’une recette disponible utilise le même ajout à la file
que son bouton de commande ; il reste désactivé si un ingrédient manque à une pompe.

La case placard est indépendante de la pompe : elle renseigne l’inventaire,
mais ne rend pas un ingrédient disponible au dosage sans raccordement.
Les pompes gardent leurs numéros physiques, même si la liste contient un trou.
Le firmware retrouve les réglages par `number`, jamais par position dans la liste.
Supprimer P2 ne route donc pas les ordres destinés à P3 vers le câblage de P4.

## Persistance

`PersistentStore` utilise Preferences/NVS et alterne `config-a` / `config-b`.
Chaque blob porte longueur, révision et CRC32. L’écriture est relue ; au démarrage,
le slot valide le plus récent est chargé et validé sémantiquement. Les fichiers
web et le catalogue d’usine sont distincts des réglages NVS.
L’interface attend la réponse de sauvegarde et restaure son modèle si elle échoue.
La file est volontairement volatile pour ne pas repartir sur un verre inconnu.
La migration v2/v3 complète les identifiants des pompes, les disponibilités et les
illustrations sans toucher aux doses ni à l’étalonnage. Elle réutilise l’espace
NVS historique `cocktails-v2`, conserve l’ancien slot et enregistre la version
migrée dans l’autre slot. Des données existantes illisibles ne sont jamais
remplacées silencieusement par le catalogue d’usine : la station reste arrêtée.

`catalog.js` et la migration firmware appliquent la révision de bibliothèque 1 :
Python Colada, menthe concentrée et Coca-Cola. Ils réutilisent les noms existants,
préservent les affectations et l’étalonnage, et choisissent des identifiants libres.
L’ajout n’a lieu qu’une fois et respecte les limites du catalogue ; un catalogue
plein reste intact. Le modèle d’ajout C++ est généré depuis les données web dans
`CatalogAdditions.hpp`. L’écriture NVS suit le même mécanisme à deux slots.

## Dosage autonome

```mermaid
stateDiagram-v2
  [*] --> Attente
  Attente --> Stabilisation: mesure supérieure à 20 g
  Stabilisation --> Attente: seuil reperdu ou verre confirmé sans commande
  Stabilisation --> Dosage: une seconde au-dessus du seuil, poids stable et commande
  Attente --> Dosage: verre déjà confirmé et commande reçue
  Dosage --> Vérification: cible proche, pompe arrêtée
  Vérification --> Dosage: appoint ou ingrédient suivant
  Vérification --> Prête: dernière dose terminée
  Prête --> Attente: retrait du verre, commande suivante
  Dosage --> Attente: retrait confirmé, abandon et commande suivante
  Vérification --> Attente: retrait confirmé, abandon et commande suivante
  Dosage --> Arrêt: mesure perdue / retrait non confirmé / baisse persistante / délai / arrêt
  Vérification --> Arrêt: défaut
  Arrêt --> Attente: plateau vide + réarmement
  Arrêt --> Dosage: reprise explicite après défaut récupérable et même verre stable
  Attente --> Étalonnage: démarrage manuel
  Étalonnage --> Attente: référence retirée + fin
```

Les retours bouteille sont des tâches indépendantes par pompe : pause de 50 ms,
puis 10 s en sens inverse. La fin de dose les lance sans retarder la suivante ni
l’état prête. Ils continuent pendant le retrait et la préparation suivante ; si
celle-ci utilise la même pompe, elle annule son retour, avec 50 ms de pause avant
le versement. Un seul versement peut fonctionner, en parallèle des autres retours.
Le nouveau service exige un plateau observé vide après la boisson prête, puis un
nouveau verre stable. Toute perte de mesure ou arrêt annule les retours ; la perte
du verre pendant un versement arrête également toutes les pompes. Aucun retour
n’est restauré au redémarrage. Configuration et étalonnage attendent leur fin.

Les GPIO sont initialisés à zéro avant le Wi-Fi. Une tâche FreeRTOS prioritaire
surveille la balance et les moteurs toutes les 10 ms ; le capteur fournit une
conversion à 10 Hz. Le serveur ne commande jamais un GPIO à partir d’une dose
inventée par le navigateur. Les masses réelles, y compris les écarts à la cible,
restent visibles. Les échanges HTTP n’effectuent pas d’attente réseau sous le
verrou du contrôle moteur.

La référence de calibration est libre entre 10 et 2 000 g :
`facteur = (brut_reference − brut_zero) / masse_reference`.
Les coefficients ne sont remplacés qu’après les deux captures stables et une
sauvegarde confirmée. La masse stable du verre est capturée à sa détection et
actualisée au début de la commande. Pendant le dosage, la tare reste fixe
et la masse nette est la masse mesurée moins la tare du verre.
Un HX711 ne peut pas savoir si ce verre contient déjà du liquide : cette limite
est indiquée dans la procédure de montage et d’interruption.

## Montage évolutif

`hardware/wiring.json` est la référence des GPIO, tensions et capteur.
`prepare_firmware.py` génère le header, le tableau et le schéma SVG à partir du
même fichier, puis copie l’interface et le catalogue vers le projet firmware.
Les changements futurs de pompes, drivers ou capteur doivent faire évoluer
cette référence et la notice. Les fusibles et ILIM nécessitent encore le courant
réel des moteurs ; aucune valeur n’est déduite du débit volumique.

## Organisation du contrôle et des vues

`StationControl.hpp` est la machine d’états du service. Elle reçoit une observation
horodatée de la balance et la prochaine recette, puis rend les douze commandes
PWM et un événement de retrait. Le firmware et les tests natifs compilent ce
même contrôleur. Il utilise un `enum class` pour les phases ; `phaseName()` traduit
l’état vers le contrat HTTP. `ControlLimits.hpp` nomme les seuils communs sans
modifier le brochage ni les temporisations électriques du manifeste matériel.

`RecipePlanning.hpp` prépare les plans de dose à la commande et après une nouvelle
affectation. La tâche moteur ne relit pas le JSON et n’alloue aucune chaîne pour
choisir une pompe à chaque cycle.

`main.cpp` adapte les périphériques, la file, la persistance et HTTP : acquisition
HX711 non bloquante, mise à zéro des sens opposés avant activation, événements
sous verrou et réponses réseau après libération du verrou. Chaque route possède
un gestionnaire nommé. Aucun HTTP n’est nécessaire au déroulement d’un service.

Dans le navigateur, `pump-returns.js` sépare les retours du simulateur de sa file
et du verre ; `station-state.js` regroupe les préconditions de l’interface et
`station-view.js` produit les textes du live sans effets de bord. `api.js` rejette
les réponses trop anciennes avant de remplacer l’état ou l’étalonnage. Les
modules restent utilisables sur l’ESP32 et dans l’export HTML autonome.

`station-circuit.js` présente le circuit hydraulique à partir des états moteurs
transmis. Les éléments SVG restent en place entre les mesures pour garder une
animation continue ; seuls les sens, les textes et le niveau du verre changent.
Les animations sont désactivées avec `prefers-reduced-motion` ; les flèches et
les libellés restent lisibles. Le firmware publie les consignes appliquées après
la mise à jour des sorties, sous le même verrou que l’état du service. La tare
capturée est volatile, remise à vide au retrait et à l’étalonnage.
