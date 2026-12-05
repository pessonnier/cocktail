<!-- Généré depuis wiring.json ; ne pas modifier à la main. -->
# Affectation des broches — révision 5

| Driver | IN1 (PWM dosage, bas au retour) | IN2 (bas au dosage, PWM retour) |
| --- | --- | --- |
| Pompe 1 | GPIO25 | GPIO26 |
| Pompe 2 | GPIO27 | GPIO14 |
| Pompe 3 | GPIO18 | GPIO19 |
| Pompe 4 | GPIO23 | GPIO13 |
| Pompe 5 | GPIO21 | GPIO22 |
| Pompe 6 | GPIO16 | GPIO17 |

Les emplacements 5 et 6 sont optionnels. Les GPIO16/17 de la pompe 6 sont
réservés à cette cible ESP32-WROOM-32 ; ne pas utiliser cette extension sur WROVER.
Supprimer une pompe dans l’interface ne renumérote aucune autre sortie.

- HX711 DOUT : GPIO32 ; SCK : GPIO33.
- HX711 VCC/VDD : 3,3 V ; GND : COM ; RATE bas : 10 mesures/s.
- Arrêt NC : GPIO34, rappel externe 10 kΩ vers 3V3, contact vers GND.
- PWM : 20000 Hz, 8 bits, deux canaux par pompe, un seul versement, retours indépendants en parallèle.
- Retour bouteille optionnel : 10 s après chaque dose ; pause de 50 ms avant inversion.
- ATX : +12 V moteurs, +5 V vers 5V ESP32 ; masse COM commune.
- S1 maintenu : PS_ON (broche 16, vert habituel) vers COM (broche 17, noir habituel).
- ATX : vue des alvéoles côté carte mère, clip en haut ; 4e et 5e positions de la rangée supérieure. Voir [le détail S1](interrupteur-atx.svg).
