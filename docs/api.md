# API locale — version 3

HTTP JSON, même origine que l’interface. Réponses non mises en cache. Pas de
compte ni jeton d’administration. Les erreurs sont `{ "error": "message" }`.
La découverte matérielle se fait par `GET /api/info`, qui identifie
`device: "code-cocktails-esp32"` et `storage: "nvs"`.
`firmwareVersion` indique la version du programme installé. Le pied de page
la présente à côté de la version des fichiers web. Le champ numérique `version`
reste la version de l’API.
`pumpWiring: true` indique que le firmware permet de configurer les pilotes et
les GPIO des pompes.

| Route                        | Méthode | Objet / réponse                                                                                                                                                                    |
| ---------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/api/info`                  | GET     | Identité du firmware                                                                                                                                                               |
| `/api/config`                | GET     | Configuration persistante v3 complète                                                                                                                                              |
| `/api/config`                | PUT     | Même schéma avec révision courante ; réponse canonique après sauvegarde NVS                                                                                                        |
| `/api/state`                 | GET     | File, masses, état des pompes et de la balance                                                                                                                                     |
| `/api/orders`                | POST    | `{recipeId, name, clientId}` ; renvoie `{order, state}`                                                                                                                            |
| `/api/orders/ID/cancel`      | POST    | Annulation non commencée ; `{cancelled, state}`                                                                                                                                    |
| `/api/stop`                  | POST    | Arrêt logiciel verrouillé ; renvoie l’état                                                                                                                                         |
| `/api/reset-fault`           | POST    | Plateau vide, capteur prêt, NC fermé ; renvoie l’état                                                                                                                              |
| `/api/resume`                | POST    | Reprise explicite après absence de débit ou poids instable ; même verre, mesure stable, tare et dose conservées                                                                    |
| `/api/manual/dose`           | POST    | `{liquid, grams}` de 1 à 500 g ; ingrédient raccordé, verre stable, file libre ou dosage manuel prêt                                                                               |
| `/api/manual/finish`         | POST    | Coupe le versement manuel en cours et attend une mesure stable pour le comptabiliser                                                                                               |
| `/api/manual/takeover`       | POST    | `{orderId}` ; arrête le service automatique de la commande de tête, conserve son verre et ses mesures, et laisse les autres commandes en attente |
| `/api/scale/tolerance`       | POST    | `{massToleranceGrams}` entre 0,05 et 2 g, sauvegardé en NVS ; renvoie `{configuration, state}`                                                                                     |
| `/api/calibration/start`     | POST    | `{referenceGrams}` entre 10 et 2 000 ; accessible même en cas de défaut, coupe toutes les pompes                                                                                   |
| `/api/calibration/zero`      | POST    | Capture brute stable du plateau vide                                                                                                                                               |
| `/api/calibration/reference` | POST    | `{calibratedAt: "ISO UTC"}` ; capture provisoire, renvoie l’état                                                                                                                   |
| `/api/calibration/finish`    | POST    | Référence retirée, sauvegarde NVS ; renvoie `{configuration, state}`                                                                                                               |
| `/api/calibration/cancel`    | POST    | Sortie même si la mesure est indisponible. Les coefficients déjà enregistrés restent en vigueur. Si les conditions de reprise ne sont pas réunies, la station exige un réarmement. |

Une configuration dépassée renvoie 409. Les erreurs de validation renvoient 400 ;
une écriture NVS échouée renvoie 500 et conserve l’ancien instantané. Le serveur
ne permet pas de modifier les coefficients de calibration par un PUT ordinaire :
utiliser les deux captures. La file est limitée à 12 commandes. `clientId` sert
au badge « Vous », pas à un contrôle de droits.

L’état comporte notamment `phase`, `mass`, `measuredMass`, `grossMass`, `glass`,
`queue`, `ingredientIndex`, `served`, `sensorReady`, `calibrationRequired`,
`calibrating`, `zeroCaptured`, `calibrationComplete` (référence capturée),
`calibrationReference`, `massToleranceGrams`,
`fault`, `priming`, `returnRemainingMs`, `returns`, `configurationAllowed` et `configRevision`. Chaque commande inclut sa copie `recipe`.
Les phases sont `waiting`, `stabilizing`, `filling`, `settling`, `returning`, `ready`,
`motor-test`, `calibrating` et `fault`. L’interface ne déduit pas la masse du temps écoulé.

`POST /api/motor-test/start` reçoit `{pump, direction, pwm}` avec une pompe
configurée, `forward` ou `reverse` et un entier de 1 à 255.
L’ESP32 applique le PWM pendant une seconde après la pause d’inversion de 50 ms.
`POST /api/motor-test/stop` arrête l’essai. Les deux routes renvoient l’état.
`motorTestAvailable` signale la disponibilité et `motorTest` contient
`{pump, direction, pwm, remainingMs}` pendant l’essai.
La station exige une file vide et aucun dosage, retour ou étalonnage.
Si la balance est étalonnée, elle surveille aussi le plateau vide pendant l’essai.

Annuler le cocktail en tête lorsqu’un verre est attendu retire la commande et
déclenche le retour de toutes les pompes configurées. Le champ
`returningAfterCancellation` signale ce retour général. Après la pause de 50 ms,
les pompes tournent en sens inverse pendant 10 s et le dosage suivant attend
leur arrêt. L’annulation d’une commande plus loin dans la file laisse les pompes
dans leur état courant.

`canResume` indique si la dose interrompue peut reprendre sur le verre présent.
`POST /api/resume` accepte `{orderId}` pour viser la commande affichée.
`manualTakeoverAvailable` autorise le passage en manuel. Le versement est
arrêté immédiatement et la dose partielle est pesée avant le prochain ajout.
`POST /api/manual/finish` accepte `{orderId}` pour arrêter le versement désigné.
Si le versement a changé entre-temps, l’ESP32 renvoie 409.
`POST /api/manual/recipe` reçoit `{orderId, name, ingredients?}` et renvoie
`{configuration, state}` après enregistrement en NVS. `manualRecipeOrderId`
identifie le dernier cumul mesuré. `manualRecipeAvailable` indique si ce cumul
est prêt à être enregistré et si les pompes sont arrêtées. Par défaut, les
masses de la recette viennent de l’ESP32 et sont arrondies au dixième de gramme.
Le tableau facultatif `ingredients` contient les quantités à enregistrer pour
les ingrédients mesurés. Une recette accepte au moins 0,1 g par ingrédient
et jusqu’à 500 g au total.
`manualAvailable` autorise une nouvelle dose manuelle. `manualDoseMass` est
la masse de la dose manuelle en cours ou validée. `manualMasses` contient les
totaux validés par ingrédient, sous forme de `{liquid, grams}`. La station
conserve les 16 derniers dépassements dans `doseWarnings` jusqu’au redémarrage.
`lastInterruption` contient l’identifiant de la dernière commande abandonnée
après retrait du verre (`orderId`) et la dernière masse nette mesurée (`mass`).
Pendant l’étalonnage, `calibrationDiagnostic` décrit l’état des mesures, le
nombre d’échantillons, leur variation brute et les actions disponibles. Les
16 derniers événements d’étalonnage restent accessibles dans
`calibrationEvents` jusqu’au redémarrage.

## Nouveaux champs v3

- Le champ facultatif `pumps[].wiring` décrit le pilote et les GPIO. Un profil
  implicite utilise le DRV8871 et la paire historique du manifeste matériel.
  La configuration initiale déclare le L298N pour P3 et P4. Au démarrage, la
  migration ajoute ce profil aux pompes P3 et P4 qui ont un câblage implicite
  et un GPIO d’activation libre. En cas de conflit, la migration consigne le
  profil DRV8871 existant dans `wiring`. Au format JSON, P4 utilise
  `{"driver":"l298n","channel":"B","in1":23,"in2":13,"enable":21}`.
  Les clés `in1` et `in2` désignent les deux entrées de direction du canal, donc
  `IN3` et `IN4` sur le canal B. `enable` désigne `ENA` ou `ENB` et est requis
  pour un L298N. Avec `driver: "drv8871"`, renseigner seulement `in1` et `in2`.
  Les GPIO doivent appartenir à `motorOutputPins` dans le manifeste et chaque
  GPIO ne peut apparaître qu’une fois parmi les pompes configurées. Le firmware
  conserve un câblage personnalisé si un client ancien omet le champ lors d’un
  PUT. Un changement de câblage exige une station au repos et une file vide.
  Les sorties sont mises à zéro avant leur réaffectation après sauvegarde NVS.
- `massToleranceGrams` fixe la tolérance de mesure et de dosage en grammes.
  Les anciens réglages prennent la valeur 0,2 g. La station refuse le changement
  pendant un dosage et entre la capture de référence et sa sauvegarde.
- Un ingrédient contient `inCupboard: true|false`, indépendant de `pump`.
- `pumps` est une liste de zéro à six objets `{number, pwm, flowMlMin}`. `number`
  est une sortie physique entre 1 et 6, unique et stable. Une affectation ne peut
  désigner une pompe absente. En supprimant une pompe, mettre ses affectations à
  `null` dans le même instantané PUT.
- Chaque pompe peut aussi contenir `returnToBottle: true|false`. Une valeur
  absente dans les réglages existants est migrée vers `true`. L’option est
  sauvegardée en NVS et concerne toutes les doses utilisant cette pompe.
  Chaque dose terminée lance un retour indépendant en arrière-plan, sans phase
  `returning`. `returns` contient `{pump, remainingMs}` pour chaque retour actif ;
  `returnRemainingMs` est leur maximum, ou zéro. Les 10 000 ms de rotation
  commencent après une pause de 50 ms. Le service passe immédiatement à la dose
  suivante ou à `ready`. Le retrait est alors normal et les retours continuent.
  Une nouvelle dose peut interrompre le retour de sa pompe ; une pause de 50 ms
  sépare les sens. Les autres retours continuent. L’étalonnage interrompt les
  retours actifs. Le PUT de configuration attend leur fin. `configurationAllowed`
  indique que les sorties ont effectivement été arrêtées et que la station peut
  accepter les réglages, y compris au cycle exact d’expiration d’un retour.
  Un arrêt/défaut annule tous les retours, sans reprise automatique.
  `priming: true` signale le remplissage initial du tuyau au dosage suivant ;
  l’amorçage dispose de 15 s avant l’arrivée du liquide.
- Une recette contient `illustration`, choisi parmi les 28 identifiants de
  `web/illustrations.js`. Une illustration inconnue est refusée côté ESP32.
- `libraryRevision` est un entier non négatif à préserver dans les instantanés.
  La révision 1 ajoute Python Colada (10 g de menthe concentrée, 170 g de
  Coca-Cola) aux configurations antérieures, une seule fois.
  La révision 2 ajoute les cinq recettes pomme, orange, menthe et Coca-Cola
  en conservant les affectations et les recettes présentes.
  La révision 3 du firmware met à jour les affectations seulement si les
  quatre pompes utilisent encore la combinaison d’origine.

Les fichiers web et le firmware doivent être mis à jour ensemble. Les anciennes
configurations NVS v2 sont migrées au démarrage avant de reprendre le service.

## Circuit animé et tare (0.8.0)

`GET /api/state` expose `glassTare` (grammes du verre capturés après une seconde
au-dessus du seuil de 20 g augmenté de la tolérance et stabilisation, ou `null`
avant capture et après retrait).
La tare et la confirmation de chaque dose utilisent la moyenne d’un historique
de mesures dont l’écart entre le minimum et le maximum reste inférieur à la
tolérance configurée.
Lorsque cette tare est disponible, `mass` et `measuredMass` correspondent à
`grossMass - glassTare`. L’état expose aussi `motorStates`, une liste de six
objets `{pump, direction, pwm}`. `direction` vaut `forward`, `reverse` ou `stopped` ;
`pwm` est la consigne effectivement écrite dans les canaux LEDC, entre 0 et 255.
L’arrêt logiciel remet également cet instantané à zéro. Les pauses de sens de
50 ms sont donc visibles comme des moteurs arrêtés, même si un retour est prévu.

Il ne s’agit pas d’une mesure de vitesse de rotation ni d’un débitmètre. Le live
anime symboliquement les sens commandés, conserve la masse HX711 comme mesure,
et arrête les animations en cas de perte de connexion. Un firmware ne transmettant
pas `motorStates` affiche un état indisponible, sans inventer une rotation à
partir de la phase de service. Ces champs n’affectent ni le dosage ni la NVS.
