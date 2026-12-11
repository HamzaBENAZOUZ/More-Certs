# MoreCertifs

Site web et application Android pour réviser les certifications de ce dépôt
(AWS, Claude, Databricks, Google Cloud, Azure, Terraform, Kubernetes, PMP, SnowPro, Python, GitHub Actions…).

- **Catalogue** : 32 parcours, 1 262 ressources (slides PDF, decks complets, fichiers des hands-on), recherche, filtres par éditeur et par type.
- **Fiche parcours** : modules groupés par domaine d'examen, bouton « Continuer », lien vidéo YouTube, ouverture et téléchargement des PDF.
- **Progression** : modules cochés, favoris, notes et date d'examen (compte à rebours). Sans compte, tout est gardé sur l'appareil ; avec un compte, c'est synchronisé entre le site et l'appli.
- **Android** : la même application, empaquetée avec Capacitor (`com.morecertifs.app`).

## Architecture

| Élément | Où |
|---|---|
| Front (Vite, JavaScript sans framework) | `src/`, `index.html` |
| Application Android (Capacitor) | `android/` |
| Base de données | Supabase, projet existant **cissp**, tables préfixées `mc_` |
| Schéma | déjà appliqué dans Supabase (aucun fichier SQL dans le dépôt) |
| Catalogue (données) | `scripts/generate_catalog.py` → `public/catalog.json` (+ `supabase/seed.sql` généré localement, non versionné) |
| CI | `.github/workflows/morecertifs.yml` (site sur GitHub Pages + APK) |

### Tables Supabase

| Table | Contenu | Accès |
|---|---|---|
| `mc_certifications` | un parcours par dossier du dépôt | lecture publique |
| `mc_resources` | un fichier (PDF, zip, script…) par ligne | lecture publique |
| `mc_progress` | modules lus par utilisateur | chacun ses lignes (RLS) |
| `mc_favorites` | parcours favoris | chacun ses lignes (RLS) |
| `mc_notes` | notes et date d'examen par parcours | chacun ses lignes (RLS) |

Les autres tables du projet ne sont pas touchées. L'appli lit le catalogue dans Supabase
et retombe sur `public/catalog.json` (embarqué) si le réseau ne répond pas.

## Développer

```bash
cd morecertifs
npm install
npm run dev          # http://localhost:5173
npm run build        # site statique dans dist/
```

Node 24 est requis par la CLI Capacitor.

## Ajouter ou mettre à jour une certification

1. Ajouter le dossier du cours à la racine du dépôt (même structure que les autres, avec son README).
2. `npm run catalog` regénère `public/catalog.json` et `supabase/seed.sql` (ce dernier reste en local, il est ignoré par git).
3. Exécuter `supabase/seed.sql` dans l'éditeur SQL de Supabase (chaque bloc est idempotent : upsert + suppression des fichiers disparus).

## Application Android

À chaque push sur `main`, la CI construit `MoreCertifs.apk` et le publie dans la release
**morecertifs-latest** du dépôt. Pour l'installer : télécharger l'APK sur le téléphone et l'ouvrir
(autoriser l'installation depuis cette source).

En local (Android Studio + SDK installés) :

```bash
npm run android:sync   # build web + copie dans android/
npm run android:open   # ouvre Android Studio
```

Pour une version signée (Play Store), ajouter ces secrets au dépôt :
`MORECERTIFS_KEYSTORE_BASE64`, `MORECERTIFS_KEYSTORE_PASSWORD`, `MORECERTIFS_KEY_ALIAS`, `MORECERTIFS_KEY_PASSWORD`.
La CI produira alors aussi `MoreCertifs-release.apk` et `MoreCertifs-release.aab`.

## Mise en ligne du site

GitHub Pages doit utiliser **GitHub Actions** comme source (Settings → Pages → Build and deployment → Source).
Le site sera alors publié à chaque push sur `main`.

Dans Supabase (Authentication → URL Configuration), ajouter l'URL du site aux *Redirect URLs*
pour que les liens de confirmation et de réinitialisation de mot de passe reviennent sur MoreCertifs.

## Lecture des vidéos avec LibreTube

Le bouton **▶ Vidéo** ouvre un menu :

- **Lire dans LibreTube** : lance la vidéo dans LibreTube ([fork](https://github.com/HamzaBENAZOUZ/LibreTube), paquet `com.github.libretube` ou `com.github.libretube.debug`).
- **Télécharger la vidéo** (appli Android) : ouvre la fenêtre de téléchargement de LibreTube (qualité, audio, langue des sous-titres).
- **Configurer et activer les sous-titres** (appli Android) : ouvre les réglages de LibreTube. Choisir *Lecteur → Langue des sous-titres par défaut* active les sous-titres automatiquement à chaque lecture.

Côté Android, c'est le plugin natif `LibreTubePlugin.java` (intents vers `RouterActivity`, `DownloadActivity`, `SettingsActivity`). Sur le site ouvert dans Chrome Android, un lien `intent://` ouvre LibreTube (repli YouTube). Sur ordinateur, la vidéo s'ouvre sur YouTube.
