# RAZ Store

Store personnel pour distribuer mes applications (Android, Windows, macOS, Linux et apps web). Node ≥ 22.13, aucune dépendance (SQLite intégré). Interface en français, anglais et malgache, installable comme une app (PWA), avec mode sombre automatique.

```bash
ADMIN_PASSWORD='12-caracteres-minimum' npm start
npm test
```

## Variables d'environnement

| Variable | Rôle |
|---|---|
| `ADMIN_PASSWORD` | Obligatoire, 12 caractères minimum. |
| `VIRUSTOTAL_API_KEY` | Analyse antivirus à la publication puis chaque jour. |
| `PUBLIC_URL` | Adresse publique (`https://…`) pour les aperçus de partage, le sitemap et l'API de mise à jour. |
| `WEBAPP_HOST` | Sous-domaine dédié aux apps web (ex. `play.mondomaine.com`) : elles y gardent leur `localStorage`. Sans lui, elles tournent en bac à sable sur le même domaine, sans stockage. |
| `BACKUP_S3_ENDPOINT`, `BACKUP_S3_BUCKET`, `BACKUP_S3_ACCESS_KEY`, `BACKUP_S3_SECRET_KEY`, `BACKUP_S3_REGION` | Sauvegarde complète quotidienne vers un stockage compatible S3 (AWS, Cloudflare R2, Backblaze B2). |
| `NODE_ENV=production`, `TRUST_PROXY=1` | Cookie Secure, IP réelle derrière un proxy. |
| `DATA_DIR`, `PORT` | Dossier des données (disque persistant obligatoire) et port. |

## Sécurité

Chaque fichier est reçu en flux sur le disque, son vrai format est vérifié, son SHA-256 publié et signé en Ed25519. Le certificat d'un APK est extrait et doit rester identique d'une version à l'autre. VirusTotal analyse chaque fichier (jusqu'à 650 Mo) puis le ré-analyse chaque jour ; un fichier signalé est bloqué. Les visiteurs peuvent vérifier un fichier téléchargé par glisser-déposer, sans qu'il quitte leur appareil.

L'admin (`/admin`) est protégé par mot de passe, double authentification TOTP, sessions et limites d'essais conservées en base, protection CSRF et journal de toutes les actions. Les commentaires sont modérés et les visiteurs peuvent signaler une app.

## Sauvegarde et restauration

Une copie de la base est faite chaque jour dans `data/backups/` (7 jours gardés). Une archive complète (`base, clé de signature, sel, fichiers, icônes, captures`) se télécharge depuis l'admin, onglet Sécurité, ou part chaque jour vers S3 si configuré. Pour restaurer : arrêter le serveur, extraire l'archive dans `DATA_DIR`, relancer. Ne publiez jamais `signing-key.pem` ni `salt`.

## API de mise à jour pour vos apps

`GET /api/apps/<id>/latest?platform=android` renvoie la dernière version, son adresse, son SHA-256, sa signature et l'empreinte du certificat. Accessible depuis n'importe quelle origine.

## Nouveautés v4
Brouillons et aperçu, canal bêta par lien secret, publication programmée, liens courts (`/meteo`), page développeur (`/dev`), feuille de route (`/bientot`), journal public chaîné et signé (`/transparence`), pack hors-ligne avec manifeste signé (`/hors-ligne`, `/bundle`), réponses aux avis, notes en markdown simple, vidéo de démo, kit de partage (image avec QR), abonnements (notifications push et email confirmé), statistiques par pays et appareil, flux Atom (`/feed/:id`), publication automatique depuis les releases GitHub, alertes Telegram/email, pré-remplissage à partir d'un APK.

Variables : `SMTP_URL` (ex. `smtps://user:pass@smtp.exemple.com`), `MAIL_FROM`, `ADMIN_EMAIL`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `GITHUB_WEBHOOK_SECRET`, `GITHUB_TOKEN` (dépôts privés). Webhook GitHub : `POST /hooks/github`, événement « Releases » ; une prerelease part en bêta.

Logo : police Gulfs Display (Studio Sun, payante). Placez votre fichier sous licence dans `public/fonts/GulfsDisplay.woff2` ; sans lui, une serif système prend le relais.
