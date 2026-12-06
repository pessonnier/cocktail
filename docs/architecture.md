# Architecture et hypothèses

## Maquette actuelle

La page est constituée de fichiers statiques légers, sans service externe.
Le module `Dispenser` simule une unique station, quatre pompes et une balance.
La file est FIFO. Une seule boisson est en préparation. Le prochain utilisateur
ne passe en tête qu'après le retrait du verre terminé, jamais à la fin du dosage.

```text
File vide ── ajouter une recette ──> Attente d'un verre
Attente ── poser un verre vide / tare ──> Remplissage
Remplissage ── toutes les masses atteintes ──> Prête, pompes arrêtées
Prête ── retrait ──> Retirer la commande, avertir le suivant, attendre son verre
Remplissage ── retrait anticipé ──> Interruption, même commande en tête
```

Les doses de démonstration sont en **grammes de liquide**, pas en millilitres.
La tare retire la masse du verre vide. Chaque ingrédient a une cible distincte.
Le remplissage simulé progresse de 3 g toutes les 100 ms et s'arrête exactement
à la cible ; ce modèle ne représente ni l'inertie, ni le bruit d'une vraie balance.

### Référentiel d'exemple

| Recette | Jus d'orange (P1) | Grenadine (P2) | Tonic (P3) | Jus de citron (P4) | Total |
| --- | ---: | ---: | ---: | ---: | ---: |
| Java Sunrise | 160 g | 20 g | — | — | 180 g |
| Python Fizz | — | 15 g | 140 g | 25 g | 180 g |
| Ruby Sunset | 110 g | 20 g | 50 g | — | 180 g |
| C++ Citrus | — | — | 130 g | 50 g | 180 g |

L'ordre physique des doses est celui de `ingredients` dans `recipes.js`.
Ces recettes sans alcool servent à tester l'interface, pas à valider un montage.
Le tonic est un exemple : sa compatibilité avec les pompes et la conservation
de ses bulles devront être vérifiées, ou le liquide remplacé.

## Cible ESP32 : séparation proposée

L'ESP32 devra servir les fichiers de l'interface depuis son stockage local,
héberger la file commune et piloter le matériel. L'interface pourra consommer
une petite API HTTP, avec les mises à jour diffusées par SSE ou interrogées
périodiquement. Le choix du framework firmware reste à faire.

| Composant | Responsabilité |
| --- | --- |
| Référentiel firmware | Recettes autorisées, masses, association liquide / pompe |
| Gestionnaire de file | Identifiants de commandes, propriétaire, ordre FIFO, état |
| Contrôleur de remplissage | Tare, lecture balance, commande d'une pompe à la fois, arrêt |
| API et diffusion d'état | État commun à tous les clients, événements destinés au demandeur |
| Interface web | Carte, ajout, position et alertes ; aucune autorité sur les GPIO |

Le serveur doit être la source de vérité : verrouiller la station, valider les
recettes et associer chaque commande à un identifiant client. Le prénom n'est
pas une identité suffisante. Les boutons de simulation disparaîtront de
l'interface utilisateur réelle.

Sur le matériel, l'arrêt doit rester autonome sur l'ESP32 même si le navigateur
se ferme. Prévoir les contrôles de verre absent/instable, la limite de durée,
l'absence de progression du poids, le dépassement de masse et la reprise après
redémarrage. L'interruption ne doit jamais provoquer une reprise aveugle sur
un verre contenant déjà du liquide. Aucun de ces mécanismes matériels n'est
validé par la simulation.

## À préciser avant le firmware, sans bloquer la maquette

- Modèle exact de carte ESP32, nombre de pompes, tension et modules de commande.
- Cellule de charge, convertisseur (par exemple HX711), plage et précision visées.
- Liquides et recettes définitives, doses, taille minimale du verre et capacité.
- Détection du verre vide, tare et stabilisation du poids avant activation.
- Wi-Fi local existant ou point d'accès créé par l'ESP32.
- Avertissement souhaité : page ouverte, son, écran local ou notifications externes.
- Gestion de l'annulation, des commandes abandonnées et de la maintenance.

Garder une structure courte et commentée en français à chaque évolution.
Ajouter le firmware dans un dossier distinct une fois le matériel et sa chaîne
de compilation choisis ; ne pas mêler l'API réelle au simulateur de démonstration.
