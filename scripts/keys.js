'use strict';
// Génère les secrets à coller dans Vercel (Settings → Environment Variables)
const crypto = require('node:crypto');
const { privateKey } = crypto.generateKeyPairSync('ed25519');
const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).trim().replace(/\n/g, '\\n');
console.log('SIGNING_KEY=' + pem);
console.log('STORE_SALT=' + crypto.randomBytes(32).toString('hex'));
console.log('CRON_SECRET=' + crypto.randomBytes(32).toString('hex'));
