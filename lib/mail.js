// Client SMTP minimal : smtps:// (TLS direct, port 465), smtp:// avec STARTTLS (587), ou smtp://…?insecure=1 pour les tests locaux.
'use strict';
const net = require('node:net');
const tls = require('node:tls');
const crypto = require('node:crypto');

function reader(socket) {
  let buf = '', waiters = [];
  const onData = d => { buf += d; flush(); };
  function flush() {
    while (waiters.length) {
      const m = buf.match(/^((?:\d{3}-[^\r\n]*\r\n)*\d{3} [^\r\n]*\r\n)/); if (!m) return;
      buf = buf.slice(m[1].length); waiters.shift().ok(m[1]);
    }
  }
  socket.on('data', onData);
  return { next: () => new Promise((ok, ko) => { waiters.push({ ok, ko }); socket.once('error', ko); flush(); }), off: () => socket.off('data', onData) };
}
async function sendMail(url, { from, to, subject, text }) {
  const u = new URL(url), secure = u.protocol === 'smtps:', port = +u.port || (secure ? 465 : 587), host = u.hostname;
  let socket = await new Promise((ok, ko) => { const s = secure ? tls.connect({ host, port, servername: host }, () => ok(s)) : net.connect({ host, port }, () => ok(s)); s.setEncoding('utf8'); s.once('error', ko); });
  let rd = reader(socket);
  const cmd = async (line, expect) => { if (line != null) socket.write(line + '\r\n'); const res = await rd.next(); if (!res.startsWith(String(expect))) throw new Error(`SMTP : ${res.trim()}`); return res; };
  try {
    await cmd(null, 220);
    let ehlo = await cmd('EHLO raz-store', 250);
    if (!secure && !u.searchParams.has('insecure')) {
      if (!/STARTTLS/i.test(ehlo)) throw new Error('SMTP : STARTTLS non proposé par le serveur');
      await cmd('STARTTLS', 220); rd.off();
      socket = await new Promise((ok, ko) => { const s = tls.connect({ socket, servername: host }, () => ok(s)); s.setEncoding('utf8'); s.once('error', ko); });
      rd = reader(socket); ehlo = await cmd('EHLO raz-store', 250);
    }
    if (u.username) await cmd('AUTH PLAIN ' + Buffer.from(`\0${decodeURIComponent(u.username)}\0${decodeURIComponent(u.password)}`).toString('base64'), 235);
    await cmd(`MAIL FROM:<${from}>`, 250); await cmd(`RCPT TO:<${to}>`, 250); await cmd('DATA', 354);
    const enc = s => `=?UTF-8?B?${Buffer.from(s).toString('base64')}?=`;
    const body = Buffer.from(text).toString('base64').replace(/.{76}/g, '$&\r\n');
    const msg = [`From: RAZ Store <${from}>`, `To: <${to}>`, `Subject: ${enc(subject)}`, `Date: ${new Date().toUTCString()}`,
      `Message-ID: <${crypto.randomUUID()}@${from.split('@')[1] || 'raz.store'}>`, 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '', body].join('\r\n');
    await cmd(msg + '\r\n.', 250); socket.write('QUIT\r\n');
  } finally { socket.end(); }
}
module.exports = { sendMail };
