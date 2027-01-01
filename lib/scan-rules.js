// Règle de blocage antivirus (VirusTotal), séparée pour être testée
'use strict';
// Seules comptent les détections de vrais virus par des antivirus reconnus (les mieux notés par AV-TEST et AV-Comparatives) ;
// les autres moteurs et les étiquettes « programme indésirable » (PUP, adware, riskware…) sont affichés mais ne bloquent jamais.
const TRUSTED_AV = new Set(['Kaspersky', 'BitDefender', 'BitDefenderFalx', 'ESET-NOD32', 'Avast', 'Avast-Mobile', 'AVG', 'Microsoft', 'Sophos', 'Symantec',
  'Symantec Mobile Insight', 'TrendMicro', 'TrendMicro-HouseCall', 'McAfee', 'McAfeeD', 'Trellix (ENS)', 'F-Secure', 'GData', 'Avira', 'Fortinet', 'DrWeb', 'Malwarebytes', 'Google']);
const NOT_VIRUS = /\b(pup|pua|adware|riskware|not-a-virus|unwanted|potentially|hacktool|tool|grayware|greyware|optional|monitor|spr)\b|^(pup|pua|riskware|adware)[\/.:]/i;
const realHit = (engine, label = '') => TRUSTED_AV.has(engine) && !NOT_VIRUS.test(label);
// Blocage dès que 2 antivirus reconnus y voient un vrai virus ; une seule détection reconnue, ou seulement des alertes ignorées : affichée sans bloquer
const BLOCK_AT = Math.max(1, Number(process.env.VT_BLOCK_AT) || 2);
const scanStatus = (real, any = real) => real >= BLOCK_AT ? 'flagged' : any > 0 ? 'minor' : 'clean';
module.exports = { TRUSTED_AV, NOT_VIRUS, realHit, BLOCK_AT, scanStatus };
