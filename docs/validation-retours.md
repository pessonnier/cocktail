# Retours bouteille parallèles — validation 0.7.1

Le service se termine après la vérification de la dernière dose par la balance.
Les retours de 10 s continuent indépendamment ; ils ne prolongent pas le service.
Un autre ingrédient ou une autre boisson peut être versé pendant ces retours.
Une pompe réutilisée interrompt son retour et respecte 50 ms entre les sens.

## Vérifications automatiques

- `npm test` : transitions du simulateur, toutes les paires de pompes affectées,
  retrait à 100 étapes successives, retrait final, file vide, annulation d’une
  commande en attente, nouvelle boisson, étalonnage refusé pendant les retours,
  arrêt et redémarrage sans reprise.
- `npm run test:firmware` : le vrai `StationControl`, compilé aussi dans le
  firmware, et ses contrôleurs de dose et de retours :
  36 paires de sorties, verre présent/absent, limites 0/49/50 ms et fin des 10 s,
  six retours simultanés, réutilisation avant/pendant/après un retour et
  débordement de `millis()` et instant d’expiration d’un retour avant coupure
  physique de sa sortie. Le modèle physique à 200 ml/min échantillonne la
  balance à 10 Hz avec les 16 mesures d’historique utilisées pour la stabilité.
  Les retraits, pertes de mesure et arrêts sont injectés
  toutes les 37 ms sur une fenêtre de 12 s pendant deux boissons successives.
  Cela couvre 975 injections de défaut et un enchaînement sans défaut.
  Les sorties sont vérifiées : un seul sens par moteur, un seul versement,
  pas de versement après détection d’absence du verre, arrêt de tous les moteurs
  sur défaut et aucune reprise automatique.
- `npm run test:ui` : export autonome, masse live conservée, état prête avec
  compteurs de retours, retrait normal, compteurs continuant sur file vide,
  affichage distant des retours et amorçage.
- `npm run check` : vérification ESLint, formatage Prettier/clang-format,
  tests JavaScript, interface exportée, C++ natif et export Python UTF-8.
  Les tests HTTP couvrent aussi les réponses retardées, les notifications après
  reconnexion et la priorité de l’arrêt sur l’affichage d’étalonnage.
- Vérification mémoire native avec AddressSanitizer et UndefinedBehaviorSanitizer.
- Parcours Chromium à 320, 390, 768 et 1280 px : deux boissons sur la même pompe
  pendant les retours, retrait anticipé, masse live, protection de l’étalonnage,
  absence de débordement horizontal et d’erreur JavaScript.
- Compilation ESP32 DevKit V4, image LittleFS et compilation de vérification S3.

## Limites du modèle et contrôle sur montage

Ces simulations vérifient les décisions logicielles ; elles ne reproduisent pas
les vibrations de plusieurs moteurs, les gouttes résiduelles, les bulles, le
siphonnage ou le temps d’amorçage réel. La pompe attend au moins une seconde à
l’arrêt avant la vérification finale. Une dose est validée lorsque l’écart des
mesures est inférieur à 0,2 g et que leur moyenne atteint la cible à la tolérance
de dosage près. Après cinq secondes sans stabilisation, la station signale un défaut.

À 10 Hz, le retrait est connu à la prochaine mesure, normalement sous 100 ms,
plus le cycle de contrôle de 10 ms. Une mesure perdue provoque un arrêt au-delà
de 500 ms. Une balance seule ne garantit donc pas zéro goutte pendant le retrait
physique. Pour exiger une coupure indépendante plus rapide, ajouter un détecteur
de présence du verre ; son matériel et son branchement restent à définir.

Sur le montage, confirmer les seuils de masse avec plusieurs moteurs en marche,
la durée d’amorçage, le sens réel des débits et le courant total du rail 12 V.
Maintenir les sorties des tuyaux au-dessus de la boisson pour que le retour
n’aspire pas son contenu vers une bouteille.

## Complément 0.8.0 — circuit live

Les 36 tests JavaScript incluent les deux sens de rotation, la pause de 50 ms,
le retour simultané au dosage suivant, le maintien des éléments SVG entre les
mesures, les libellés de tare et l’absence de faux liquide pendant l’étalonnage.
L’interface exportée vérifie aussi les valeurs de tare et les commandes de pompes
reçues de l’ESP32. Les tests natifs vérifient la capture puis l’effacement de la
tare au retrait, en conservant les 975 injections de défaut du séquencement.

Chromium vérifie le nouveau circuit à 320, 390, 768 et 1280 px : sens opposés,
rotors centrés, animations continues, absence de débordement horizontal et
flèches conservées avec le mouvement réduit. Le firmware publie ses consignes
PWM ; aucune mesure de vitesse de moteur ou de débit dans les tuyaux n’est ajoutée.
