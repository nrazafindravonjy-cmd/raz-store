# RAZ Store

Store personnel pour distribuer mes applications (Android, Windows, macOS, Linux et apps web). Node ≥ 22.13, aucune dépendance (SQLite intégré).

```bash
ADMIN_PASSWORD='12-caracteres-minimum' VIRUSTOTAL_API_KEY='optionnel' npm start
```

Tout se gère sur `/admin` : publication, nouvelles versions avec notes « Quoi de neuf », captures d'écran, retrait d'une version (la précédente redevient disponible), modération des commentaires, statistiques sur 30 jours et double authentification (TOTP).

Contrôles appliqués à chaque fichier : vrai format vérifié, SHA-256 publié, signature Ed25519, certificat Android extrait et imposé identique d'une version à l'autre, analyse VirusTotal à la publication puis chaque jour (fichier signalé = bloqué). Une app web (zip avec `index.html`) est extraite sans chemins dangereux et servie sur `/play/<id>/` dans un bac à sable CSP : elle ne peut lire ni les cookies ni les données du store, mais elle n'a pas non plus accès à `localStorage`.

En production : `NODE_ENV=production`, `TRUST_PROXY=1` derrière un proxy, `PUBLIC_URL=https://votre-domaine` pour les aperçus de partage, HTTPS obligatoire et un disque persistant pour `data/` (ou `DATA_DIR`). Sauvegardez `data/signing-key.pem` et `data/salt` sans jamais les publier.
