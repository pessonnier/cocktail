# Conventions et vérifications

Utiliser Node.js 24 et Python 3. Installer les outils web avec `npm ci` et le
formateur C++ avec `python3 -m pip install -r tools/requirements-quality.txt`.
La compilation et les bibliothèques Arduino suivent [la préparation ESP32](docs/compilation.md).

## Style

- Fichiers UTF-8, fins de ligne LF, espaces, dernière ligne terminée ; `.editorconfig`
  fixe ces règles. Toujours préciser `encoding="utf-8"` pour les fichiers texte Python.
- JavaScript : modules ES, `const` par défaut, égalité stricte, accolades explicites,
  deux espaces, point-virgule. Prettier 3.7.4 et ESLint 10 fixent et vérifient le style.
- C++ : C++17, style Google adapté à deux espaces et 100 colonnes avec clang-format
  19.1.7. Utiliser des phases typées, des seuils nommés, des objets RAII non copiables
  pour les verrous, et des interfaces sans allocation pour le contrôle moteur.
- Python : conventions PEP 8, quatre espaces et fonctions nommées pour les opérations
  d’export. Les scripts restent utilisables sous Windows et Linux.

Nommer les fonctions par leur action et garder une responsabilité par module.
Les commentaires expliquent les contraintes (pause de sens, stabilité du poids,
propriété du verre, verrou, ordre des réponses), plutôt que de paraphraser le code.
Les commentaires de développement restent dans les sources et la documentation.

## Séquencement

`StationControl` décide du cycle du verre, de la dose et des retours indépendants.
La tâche moteur fournit une observation par cycle de 10 ms ; elle ne bloque pas
sur HTTP. Les deux sens d’un moteur sont exclusifs. Une dose réutilisant une pompe
annule son retour avec 50 ms de pause ; aucun autre retour ne retient le service.
Un arrêt annule les moteurs et reste verrouillé jusqu’au réarmement explicite.

Le retrait n’est validé qu’après la dernière dose vérifiée et l’observation d’un
plateau vide. Le service suivant attend un nouveau verre stable. Toute modification
de cette séquence doit être vérifiée dans `tests/firmware-station.cpp`, qui compile
le contrôleur de production ; ne pas recopier sa machine d’états dans le test.

## Commandes

```sh
npm run format       # applique Prettier et clang-format
npm run lint         # vérifie les erreurs JavaScript
npm run format:check # vérifie le style sans écrire
npm run check        # style, tests web/UI, C++ et Python
```

Les tests C++ demandent `g++`. Installer ArduinoJson avec PlatformIO pour exécuter
également les tests du schéma JSON et du stockage NVS ; `ARDUINOJSON_DIR` permet
d’utiliser une installation existante. Les compilations ESP32 et S3 restent des
vérifications séparées ; le profil S3 ne commande aucun moteur.

Ne pas formater ni modifier directement `HardwarePins.hpp`, `DefaultConfig.hpp`,
`CatalogAdditions.hpp`, `IllustrationCatalog.hpp`, `web/hardware.js`, `firmware/data`
ou les schémas générés. Modifier leur source puis lancer `npm run prepare:firmware`
et `python3 tools/prepare_firmware.py --check`.

Les vérifications automatiques ne remplacent pas les essais sur montage : courant
simultané des moteurs, vibrations de la balance, sens des débits et gouttes après
coupure. Les broches sont inchangées en version 0.7.1, schéma révision 5.
