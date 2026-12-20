# RAZ STORE

Store perso pour distribuer mes apps, sans dépendance (Node ≥ 20).

```bash
ADMIN_PASSWORD='un-mot-de-passe-long' VIRUSTOTAL_API_KEY='optionnel' npm start
```

Publier : `/admin`. Chaque fichier est haché SHA-256, signé Ed25519 (`data/signing-key.pem`, à sauvegarder et ne jamais publier), puis vérifié sur VirusTotal ; un fichier en alerte n'est plus téléchargeable. À déployer derrière HTTPS (Render, Railway, VPS + Caddy), avec un disque persistant pour `data/`.
