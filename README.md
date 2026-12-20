# RAZ Store

Store personnel pour distribuer mes applications. Node ≥ 22.13, aucune dépendance (SQLite intégré).

```bash
ADMIN_PASSWORD='12-caracteres-minimum' VIRUSTOTAL_API_KEY='optionnel' npm start
```

Publication sur `/admin` : nom, accroche, catégorie, icône et fichier. Le serveur vérifie le vrai format du fichier, calcule son SHA-256, le signe en Ed25519 et l'analyse sur VirusTotal ; un fichier signalé n'est plus téléchargeable.

En production : `NODE_ENV=production` (cookie Secure), `TRUST_PROXY=1` derrière un proxy, HTTPS obligatoire, et un disque persistant pour `data/` (ou `DATA_DIR`). Sauvegardez `data/signing-key.pem` et `data/salt` sans jamais les publier.
