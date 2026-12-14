<!-- Généré depuis wiring.json ; ne pas modifier à la main. -->
# Affectation des broches — révision 7

| Pompe | Pilote | Dosage | Retour | PWM séparé |
| --- | --- | --- | --- | --- |
| P1 | DRV8871 | `IN1` ← GPIO25 | `IN2` ← GPIO26 | — |
| P2 | DRV8871 | `IN1` ← GPIO27 | `IN2` ← GPIO14 | — |
| P3 | L298N canal A | `IN1` ← GPIO18 | `IN2` ← GPIO19 | `ENA` ← GPIO21 |
| P4 | L298N canal B | `IN3` ← GPIO23 | `IN4` ← GPIO13 | `ENB` ← GPIO22 |
| P5 (option, paire historique) | DRV8871 | `IN1` ← GPIO21 | `IN2` ← GPIO22 | — |
| P6 (option, paire historique) | DRV8871 | `IN1` ← GPIO16 | `IN2` ← GPIO17 | — |

P5 et P6 sont désactivées en usine. GPIO21 est utilisé par P4 dans le montage
par défaut. Si tu ajoutes P5, vérifie les GPIO proposés dans Configuration.
GPIO16 et GPIO17 sont utilisables sur l’ESP32-WROOM-32.

- HX711 DOUT : GPIO32 ; SCK : GPIO33.
- HX711 VCC/VDD : 3,3 V ; GND : COM ; RATE bas : 10 mesures/s.
- Arrêt NC : GPIO34, rappel externe 10 kΩ vers 3V3, contact vers GND.
- PWM à 20000 Hz sur 8 bits. Le DRV8871 reçoit le PWM sur l’entrée du sens choisi. Le L298N reçoit le PWM sur ENA ou ENB.
- Retour bouteille optionnel : 10 s après chaque dose ; pause de 50 ms avant inversion.
- ATX : +12 V moteurs, +5 V vers 5V ESP32 ; masse COM commune.
- S1 maintenu : PS_ON (broche 16, vert habituel) vers COM (broche 17, noir habituel).
- ATX : vue des alvéoles côté carte mère, clip en haut ; 4e et 5e positions de la rangée supérieure. Voir [le détail S1](interrupteur-atx.svg).
