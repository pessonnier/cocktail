# Code & Cocktails

Première maquette interactive du distributeur de boissons sur ESP32 DevKit V4.
Interface en français inspirée des langages de programmation. Aucun framework,
aucune image ou police distante, aucune dépendance nécessaire à l'application.

## Tester la maquette

Avec Python 3, depuis la racine du dépôt :

```sh
python3 -m http.server 3000 --bind 0.0.0.0 --directory web
```

Sur la machine qui exécute ce serveur, ouvrir `http://localhost:3000`.
Dans Codex Cloud, utiliser une connexion d'aperçu au port 3000 pour l'accès distant.
Ne pas confondre le localhost de la machine Cloud avec celui de votre ordinateur.

Pour une version autonome ouvrable directement dans un navigateur, sans serveur :

```sh
python3 tools/export.py
```

Ouvrir ensuite `dist/cocktail-demo.html`. Ce fichier contient le CSS, le JavaScript
et les illustrations ; il n'a pas besoin d'Internet. Ne pas modifier l'export :
les sources restent dans `web/`.

### Parcours de démonstration

1. Alex et Camille occupent les deux premières places. Ces commandes sont fictives.
2. Saisir votre prénom et ajouter une recette. Le badge **Vous** repère vos commandes.
3. Cliquer sur **Poser un verre** pour servir la tête de file. Le verre vide est taré,
   puis les liquides sont ajoutés successivement jusqu'à leur masse cible.
4. Attendre environ 6 secondes. La notification annonce que la boisson est prête.
5. Cliquer sur **Retirer le verre**. La commande est retirée de la file et le
   prochain demandeur est averti qu'il peut poser son verre.
6. Tester aussi le retrait en cours de dosage : la préparation s'interrompt,
   la commande reste première. Vider le verre avant de le reposer : la recette
   recommence à zéro. Un verre partiellement rempli ne doit pas être retaré
   puis complété avec une recette entière sur la future machine réelle.

Les fiches **Recette** détaillent les masses et les numéros de pompes.
Les commandes personnelles non commencées sont annulables avec **×**.
La file est limitée à 12 commandes. **Réinitialiser la démo** recharge les exemples.

L’onglet **Logs** affiche la détection et le retrait du verre, la tare et les
démarrages et arrêts des pompes avec les masses dosées. **Incidents uniquement**
isole les interruptions, par exemple si le verre est retiré pendant le dosage.
Le journal garde les 200 dernières entrées de la page, y compris si la démo est
réinitialisée. Il repart à zéro au rechargement de la page.

Les notifications sont des messages dans la page et un historique sous la cloche.
Ce ne sont pas des notifications système ou des messages envoyés sur un téléphone.
La page doit rester ouverte. Le rechargement réinitialise la simulation ; les
différents navigateurs ne partagent pas encore la même file.

## Structure et lecture du code

```text
web/
  index.html       Structure et textes de l'interface
  styles.css       Présentation et adaptation mobile, en 5 sections commentées
  recipes.js       Référentiel : liquides, pompes, recettes et masses en grammes
  simulator.js     File FIFO et cycle du verre, sans dépendance au DOM
  app.js           Affichage, actions utilisateur et notifications de la page
tests/
  simulator.test.js  Vérification du dosage et des transitions du simulateur
tools/
  export.py        Génération du HTML autonome
docs/
  architecture.md  Hypothèses et séparation du futur firmware / interface
```

Commencer par `recipes.js`, puis `simulator.js`, puis `app.js`.
Le simulateur fournit l'état ; l'interface ne pilote aucune pompe réelle.

## Vérification

Avec Node.js 20 ou plus récent, sans `npm install` :

```sh
npm test
npm run export
```

Les tests vérifient chaque dosage individuel et la masse totale, l'absence de
remplissage sans verre, le blocage de la file jusqu'au retrait, l'alerte au suivant,
l'interruption, la reprise à zéro, l'annulation, la capacité et le référentiel.

Cette livraison n'est pas encore un firmware : aucun branchement matériel n'est
nécessaire pour tester la maquette. Les points à préciser avant cette étape sont
listés dans `docs/architecture.md`.
