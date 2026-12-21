'use strict';
// Point d'entrée Vercel : toutes les URL sont réécrites vers /api?__p=/chemin (voir vercel.json)
const handler = require('../server.js');
module.exports = (req, res) => {
  const u = new URL(req.url, 'http://x'), p = u.searchParams.get('__p');
  if (p !== null) { u.searchParams.delete('__p'); req.url = (p.startsWith('/') ? p : '/' + p) + (u.search || ''); }
  return handler(req, res);
};
