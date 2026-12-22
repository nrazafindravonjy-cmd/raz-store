// Déchiffre une sauvegarde GitHub : STORE_SALT=… node scripts/decrypt-backup.js store-AAAA-MM-JJ.json.gz.enc > store.json
'use strict';
const fs = require('node:fs'), crypto = require('node:crypto'), zlib = require('node:zlib');
const salt = process.env.STORE_SALT, file = process.argv[2];
if (!salt || !file) { console.error('Usage : STORE_SALT=… node scripts/decrypt-backup.js <fichier.enc> > store.json'); process.exit(1); }
const b = fs.readFileSync(file);
if (b.subarray(0, 5).toString() !== 'RAZB1') { console.error('Ce fichier n’est pas une sauvegarde RAZ Store.'); process.exit(1); }
const key = crypto.createHash('sha256').update('raz-backup:' + salt).digest();
const d = crypto.createDecipheriv('aes-256-gcm', key, b.subarray(5, 17)); d.setAuthTag(b.subarray(b.length - 16));
process.stdout.write(zlib.gunzipSync(Buffer.concat([d.update(b.subarray(17, b.length - 16)), d.final()])));
