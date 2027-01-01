// Règle antivirus : seuls les vrais virus vus par des antivirus reconnus comptent
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { realHit, scanStatus } = require('../lib/scan-rules');

test('une étiquette de programme indésirable ne compte jamais', () => {
  for (const l of ['PUP/Android.Malct.518314', 'not-a-virus:HEUR:RiskTool.AndroidOS.Agent', 'Android.Adware.Hiddad', 'Riskware/Android.Agent', 'PUA:Win32/Presenoker'])
    assert.equal(realHit('Kaspersky', l), false, l);
});
test('un antivirus non reconnu ne compte jamais', () => {
  assert.equal(realHit('AhnLab-V3', 'Trojan/Android.Agent'), false);
  assert.equal(realHit('ObscureAV', 'Trojan.Generic'), false);
});
test('un vrai virus vu par un antivirus reconnu compte', () => {
  assert.equal(realHit('Microsoft', 'Trojan:AndroidOS/Joker.A'), true);
  assert.equal(realHit('ESET-NOD32', 'A Variant Of Android/Spy.Banker.ABC'), true);
});
test('blocage à partir de 2 détections reconnues, sinon simple mention', () => {
  assert.equal(scanStatus(0, 0), 'clean');
  assert.equal(scanStatus(0, 1), 'minor'); // cas MyPHD Journey : 1 alerte ignorée
  assert.equal(scanStatus(1, 1), 'minor');
  assert.equal(scanStatus(2, 2), 'flagged');
});
