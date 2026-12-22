'use strict';
// Textes des nouvelles pages et fonctions (fusionnés dans I18N). Malagasy à faire relire.
Object.assign(I18N.fr, {
  navSoon: 'Bientôt', navDev: 'Développeur', footerLedger: 'Journal public', footerOffline: 'Pack hors-ligne',
  featured: 'À la une', newest: 'Nouveautés', popular: 'Les plus téléchargées', updatedBadge: 'Mis à jour', betaBadge: 'Bêta', see: 'Voir l’app',
  kbd: 'Raccourcis : / rechercher · ← → naviguer', preview: 'Aperçu privé : cette app est un brouillon, invisible pour le public.',
  betaTitle: 'Version bêta', betaText: 'Vous avez reçu un lien de test. Ces versions peuvent contenir des bugs.', scheduled: d => `Programmée le ${d}`,
  dev: 'Développeur', devReply: 'Réponse du développeur', video: 'Vidéo de démonstration',
  follow: 'Me prévenir des mises à jour', followTitle: 'Être prévenu des nouvelles versions', followPush: 'Notification sur cet appareil', followEmail: 'Par email',
  emailPh: 'vous@exemple.com', followOk: 'C’est noté : vous serez prévenu', followMail: 'Vérifiez vos emails pour confirmer', unfollow: 'Ne plus être prévenu', pushDenied: 'Notifications refusées par le navigateur',
  shareKit: 'Image à partager', shareKitText: 'Une image carrée avec le QR code, pour WhatsApp, Instagram ou une affiche.', savePng: 'Télécharger l’image', copyLink: 'Copier le lien',
  soonTitle: 'Bientôt sur RAZ Store', soonText: 'Les apps en préparation. Dites-moi lesquelles vous attendez : ça m’aide à choisir.', interested: 'Ça m’intéresse', interestedOn: 'Intéressé·e', votesN: n => `${n} intéressé${n > 1 ? 's' : ''}`, nothingSoon: 'Rien d’annoncé pour l’instant.',
  devTitle: 'Qui publie ces apps', keyTitle: 'Empreinte de ma clé de signature', keyText: 'Chaque fichier du store est signé avec cette clé. Si l’empreinte change un jour sans annonce, méfiez-vous.', devApps: 'Mes apps',
  ledgerTitle: 'Journal public', ledgerText: 'Chaque publication et chaque retrait est inscrit ici. Chaque ligne contient l’empreinte de la précédente et elle est signée : impossible de modifier l’historique sans que ça se voie.',
  ledgerOk: n => `Chaîne vérifiée dans votre navigateur : ${n} entrée${n > 1 ? 's' : ''}, signatures valides.`, ledgerChain: n => `Chaînage vérifié (${n} entrées). Votre navigateur ne sait pas vérifier les signatures Ed25519.`,
  ledgerBad: 'Attention : le journal ne se vérifie pas. Prévenez-moi.', ledgerEmpty: 'Aucune entrée pour l’instant.',
  ev: { publication: 'Publication', retrait: 'Retrait', suppression: 'Suppression', 'blocage antivirus': 'Blocage antivirus', 'app rendue publique': 'Nouvelle app' },
  offTitle: 'Pack hors-ligne', offText: 'Peu de connexion ? Téléchargez plusieurs apps en un seul fichier, puis partagez-les par Bluetooth ou clé USB.',
  offPick: 'Choisissez les apps', offGo: 'Télécharger le pack', offVerify: 'Vérifier un fichier reçu', offReady: 'Cette page marche sans connexion : gardez-la en favori.',
  offMatch: (n, v, p) => `Authentique : ${n} ${v} (${p}), publié sur RAZ Store.`, offNone: 'Aucune app ne correspond à ce fichier. Ne l’installez pas.',
});
Object.assign(I18N.en, {
  navSoon: 'Coming soon', navDev: 'Developer', footerLedger: 'Public log', footerOffline: 'Offline pack',
  featured: 'Featured', newest: 'New', popular: 'Most downloaded', updatedBadge: 'Updated', betaBadge: 'Beta', see: 'View app',
  kbd: 'Shortcuts: / search · ← → navigate', preview: 'Private preview: this app is a draft, hidden from the public.',
  betaTitle: 'Beta version', betaText: 'You received a test link. These versions may contain bugs.', scheduled: d => `Scheduled for ${d}`,
  dev: 'Developer', devReply: 'Developer reply', video: 'Demo video',
  follow: 'Notify me of updates', followTitle: 'Get notified of new versions', followPush: 'Notification on this device', followEmail: 'By email',
  emailPh: 'you@example.com', followOk: 'Done: you will be notified', followMail: 'Check your inbox to confirm', unfollow: 'Stop notifications', pushDenied: 'Notifications blocked by the browser',
  shareKit: 'Image to share', shareKitText: 'A square image with the QR code, for WhatsApp, Instagram or a poster.', savePng: 'Download image', copyLink: 'Copy link',
  soonTitle: 'Coming soon to RAZ Store', soonText: 'Apps in the works. Tell me which ones you are waiting for: it helps me choose.', interested: "I'm interested", interestedOn: 'Interested', votesN: n => `${n} interested`, nothingSoon: 'Nothing announced yet.',
  devTitle: 'Who publishes these apps', keyTitle: 'My signing key fingerprint', keyText: 'Every file in the store is signed with this key. If the fingerprint ever changes without notice, be careful.', devApps: 'My apps',
  ledgerTitle: 'Public log', ledgerText: 'Every release and every removal is recorded here. Each line contains the fingerprint of the previous one and is signed: history cannot be changed unnoticed.',
  ledgerOk: n => `Chain verified in your browser: ${n} entr${n > 1 ? 'ies' : 'y'}, valid signatures.`, ledgerChain: n => `Chain verified (${n} entries). Your browser cannot check Ed25519 signatures.`,
  ledgerBad: 'Warning: the log does not verify. Please let me know.', ledgerEmpty: 'No entries yet.',
  ev: { publication: 'Release', retrait: 'Removal', suppression: 'Deletion', 'blocage antivirus': 'Antivirus block', 'app rendue publique': 'New app' },
  offTitle: 'Offline pack', offText: 'Poor connection? Download several apps in one file, then share them over Bluetooth or USB.',
  offPick: 'Choose apps', offGo: 'Download pack', offVerify: 'Verify a received file', offReady: 'This page works offline: bookmark it.',
  offMatch: (n, v, p) => `Authentic: ${n} ${v} (${p}), published on RAZ Store.`, offNone: 'No app matches this file. Do not install it.',
});
Object.assign(I18N.mg, {
  navSoon: 'Ho avy', navDev: 'Mpamorona', footerLedger: 'Rakitra ampahibemaso', footerOffline: 'Fonosana tsy misy aterineto',
  featured: 'Asongadina', newest: 'Vaovao', popular: 'Be mpaka indrindra', updatedBadge: 'Nohavaozina', betaBadge: 'Beta', see: 'Jereo',
  kbd: 'Hitsin-dalana : / hikaroka · ← → mivezivezy', preview: 'Topi-maso manokana : drafitra ity fampiharana ity, tsy hitan’ny besinimaro.',
  betaTitle: 'Dikan-teny beta', betaText: 'Nahazo rohy fitsapana ianao. Mety misy bug ireto dikan-teny ireto.', scheduled: d => `Hivoaka ny ${d}`,
  dev: 'Mpamorona', devReply: 'Valin’ny mpamorona', video: 'Horonan-tsary fampisehoana',
  follow: 'Ampahafantaro ahy ny vaovao', followTitle: 'Ho fantatra ny dikan-teny vaovao', followPush: 'Fampahafantarana amin’ity fitaovana ity', followEmail: 'Amin’ny mailaka',
  emailPh: 'ianao@ohatra.com', followOk: 'Voaray : hampahafantarina ianao', followMail: 'Jereo ny mailakao hanamafisana', unfollow: 'Atsaharo ny fampahafantarana', pushDenied: 'Nolavin’ny mpitety ny fampahafantarana',
  shareKit: 'Sary hozaraina', shareKitText: 'Sary efamira misy kaody QR, ho an’ny WhatsApp, Instagram na peta-drindrina.', savePng: 'Ampidino ny sary', copyLink: 'Adikao ny rohy',
  soonTitle: 'Ho avy ao amin’ny RAZ Store', soonText: 'Ireo fampiharana eo am-panomanana. Lazao ahy izay andrasanao.', interested: 'Liana aho', interestedOn: 'Liana', votesN: n => `${n} liana`, nothingSoon: 'Mbola tsy misy nambara.',
  devTitle: 'Iza no mamoaka ireto fampiharana ireto', keyTitle: 'Dian-tanan’ny fanalahidy fanasoniako', keyText: 'Voasonia amin’ity fanalahidy ity ny rakitra rehetra. Raha miova tsy misy fanambarana io, mitandrema.', devApps: 'Ireo fampiharako',
  ledgerTitle: 'Rakitra ampahibemaso', ledgerText: 'Voasoratra eto ny famoahana sy fanesorana rehetra. Samy misy ny dian-tanan’ilay teo aloha ary voasonia ny andalana tsirairay.',
  ledgerOk: n => `Voamarina ao amin’ny mpitetinao : andalana ${n}, sonia manan-kery.`, ledgerChain: n => `Voamarina ny rojo (andalana ${n}). Tsy mahay manamarina sonia Ed25519 ny mpitetinao.`,
  ledgerBad: 'Tandremo : tsy voamarina ny rakitra. Ampahafantaro ahy.', ledgerEmpty: 'Mbola tsy misy.',
  ev: { publication: 'Famoahana', retrait: 'Fanesorana', suppression: 'Famafana', 'blocage antivirus': 'Sakana antivirus', 'app rendue publique': 'Fampiharana vaovao' },
  offTitle: 'Fonosana tsy misy aterineto', offText: 'Ratsy ny aterineto ? Ampidino ho rakitra iray ireo fampiharana maromaro, dia zarao amin’ny Bluetooth na kile USB.',
  offPick: 'Safidio ny fampiharana', offGo: 'Ampidino ny fonosana', offVerify: 'Hamarino rakitra voaray', offReady: 'Mandeha na tsy misy aterineto ity pejy ity : tehirizo.',
  offMatch: (n, v, p) => `Marina : ${n} ${v} (${p}), navoaka tao amin’ny RAZ Store.`, offNone: 'Tsy misy fampiharana mifanaraka amin’ity rakitra ity. Aza apetraka.',
});
// v7 : pages retravaillées
Object.assign(I18N.fr, { secMore: n => `Voir les ${n} autres contrôles`, more: 'Plus', readMore: 'Lire la suite', readLess: 'Réduire', seeApp: 'Voir la fiche' });
Object.assign(I18N.en, { secMore: n => `See ${n} more checks`, more: 'More', readMore: 'Read more', readLess: 'Show less', seeApp: 'View details' });
Object.assign(I18N.mg, { secMore: n => `Hijery ireo fanaraha-maso ${n} hafa`, more: 'Hafa', readMore: 'Vakio ny tohiny', readLess: 'Afeno', seeApp: 'Hijery' });
Object.assign(I18N.fr, { contactMe: 'Me contacter', factsApps: 'Apps publiées', factsCats: 'Catégories', factsPlat: 'Plateformes', factsBase: 'Basé à' });
Object.assign(I18N.en, { contactMe: 'Contact me', factsApps: 'Published apps', factsCats: 'Categories', factsPlat: 'Platforms', factsBase: 'Based in' });
Object.assign(I18N.mg, { contactMe: 'Hifandray amiko', factsApps: 'Fampiharana navoaka', factsCats: 'Sokajy', factsPlat: 'Sehatra', factsBase: 'Monina ao' });
// Jeu des idées
Object.assign(I18N.fr, { navIdeas: 'Idées', ideasH: 'Ton idée, ma prochaine <em class="grad">app</em>',
  ideasLead: 'Propose l’app dont tu as besoin et mise tes jetons sur les meilleures idées. À la fin de chaque saison, je construis la gagnante.',
  tokensLeft: (n, t) => `<b>${n}</b> jeton${n > 1 ? 's' : ''} sur ${t} cette semaine`, tokensBack: 'Ils reviennent chaque lundi.',
  seasonEnds: d => `Fin de saison dans ${d} jour${d > 1 ? 's' : ''}`, lastWinner: (t, a) => `Gagnante de la saison passée : <b>${t}</b>${a ? ` (idée de ${a})` : ''}`,
  propose: 'Proposer une idée', ideaTitle: 'Nom de l’app', ideaTitlePh: 'Ex. : Colocation sans dispute', ideaPitch: 'À quoi elle servirait ?', ideaPitchPh: 'Une ou deux phrases : le problème et ce que l’app ferait.',
  ideaAuthor: 'Ton prénom (facultatif, pour être crédité)', send: 'Envoyer', checkingBot: 'Vérification anti-robot…', ideaSent: 'Merci ! Ton idée sera visible après validation.',
  podium: 'Le podium', inRace: 'En lice', building: 'En construction', released: 'Devenues des apps', pendingMine: 'Tes idées en attente de validation',
  noIdeas: 'Aucune idée en lice pour l’instant. Sois le premier !', by: a => `idée de ${a}`, tokensN: n => `${n} jeton${n > 1 ? 's' : ''}`, yourTokens: n => `dont ${n} de toi`,
  addToken: 'Miser un jeton', removeToken: 'Reprendre un jeton', seeTheApp: 'Voir l’app', youWon: 'Bravo : ton idée est devenue une app !', ideaBy: a => `Idée proposée par ${a}` });
Object.assign(I18N.en, { navIdeas: 'Ideas', ideasH: 'Your idea, my next <em class="grad">app</em>',
  ideasLead: 'Suggest the app you need and bet your tokens on the best ideas. At the end of each season, I build the winner.',
  tokensLeft: (n, t) => `<b>${n}</b> of ${t} token${t > 1 ? 's' : ''} left this week`, tokensBack: 'They come back every Monday.',
  seasonEnds: d => `Season ends in ${d} day${d > 1 ? 's' : ''}`, lastWinner: (t, a) => `Last season’s winner: <b>${t}</b>${a ? ` (idea by ${a})` : ''}`,
  propose: 'Suggest an idea', ideaTitle: 'App name', ideaTitlePh: 'E.g. Flatshare without fights', ideaPitch: 'What would it do?', ideaPitchPh: 'One or two sentences: the problem and what the app would do.',
  ideaAuthor: 'Your first name (optional, to get credit)', send: 'Send', checkingBot: 'Anti-bot check…', ideaSent: 'Thanks! Your idea will appear once approved.',
  podium: 'The podium', inRace: 'In the race', building: 'Being built', released: 'Now real apps', pendingMine: 'Your ideas awaiting approval',
  noIdeas: 'No ideas in the race yet. Be the first!', by: a => `idea by ${a}`, tokensN: n => `${n} token${n > 1 ? 's' : ''}`, yourTokens: n => `${n} from you`,
  addToken: 'Bet a token', removeToken: 'Take a token back', seeTheApp: 'See the app', youWon: 'Congrats: your idea became an app!', ideaBy: a => `Idea suggested by ${a}` });
Object.assign(I18N.mg, { navIdeas: 'Hevitra', ideasH: 'Ny hevitrao, ny <em class="grad">app</em> manaraka',
  ideasLead: 'Atolory ny fampiharana ilainao ary apetraho amin’ireo hevitra tsara indrindra ny jetonao. Isaky ny faran’ny vanim-potoana, ny mpandresy no amboariko.',
  tokensLeft: (n, t) => `Jeton <b>${n}</b> amin’ny ${t} sisa amin’ity herinandro ity`, tokensBack: 'Miverina isaky ny alatsinainy izy ireo.',
  seasonEnds: d => `Hifarana afaka ${d} andro ny vanim-potoana`, lastWinner: (t, a) => `Nandresy tamin’ny vanim-potoana lasa : <b>${t}</b>${a ? ` (hevitr’i ${a})` : ''}`,
  propose: 'Hanolotra hevitra', ideaTitle: 'Anaran’ny fampiharana', ideaTitlePh: 'Oh. : Trano iombonana tsy misy ady', ideaPitch: 'Inona no hanaovana azy ?', ideaPitchPh: 'Fehezanteny iray na roa : ny olana sy izay hataon’ny fampiharana.',
  ideaAuthor: 'Ny anaranao (tsy voatery)', send: 'Alefa', checkingBot: 'Fanamarinana…', ideaSent: 'Misaotra ! Hiseho rehefa voamarina ny hevitrao.',
  podium: 'Ny podium', inRace: 'Mifaninana', building: 'Amboarina', released: 'Lasa fampiharana', pendingMine: 'Ny hevitrao miandry fanamarinana',
  noIdeas: 'Mbola tsy misy hevitra. Aoka ianao no voalohany !', by: a => `hevitr’i ${a}`, tokensN: n => `jeton ${n}`, yourTokens: n => `${n} avy aminao`,
  addToken: 'Hametraka jeton', removeToken: 'Haka jeton', seeTheApp: 'Hijery ny fampiharana', youWon: 'Arahaba : lasa fampiharana ny hevitrao !', ideaBy: a => `Hevitra natolotr’i ${a}` });

Object.assign(I18N.fr, {ideasH:"Ton idée sera\u2011t\u2011elle la prochaine <em class=\"grad\">app</em> ?",how1:"Propose",how1t:"Décris l’app qui te manque, en deux phrases.",how2:"Mise",how2t:"3 jetons par semaine à placer sur tes idées préférées.",how3:"Gagne",how3t:"À la fin de la saison, je construis l’idée en tête.",rankSort:"Le classement",share:"Partager",copied:"Lien copié",pendingTag:"En attente de validation",buildingTag:"En construction",releasedTag:"Sortie",noTokens:"Plus de jetons : ils reviennent lundi.",seasonOf:p=>`Saison ${p}`,emptyCta:"Propose la première idée",charsLeft:n=>`${n} caractères restants`,lead:"en tête",betHint:"Ta mise"});
Object.assign(I18N.en, {ideasH:"Will your idea be the next <em class=\"grad\">app</em>?",how1:"Suggest",how1t:"Describe the app you’re missing in two sentences.",how2:"Bet",how2t:"3 tokens a week to place on your favourite ideas.",how3:"Win",how3t:"At the end of the season, I build the idea on top.",rankSort:"The ranking",share:"Share",copied:"Link copied",pendingTag:"Awaiting approval",buildingTag:"Being built",releasedTag:"Released",noTokens:"Out of tokens: they come back on Monday.",seasonOf:p=>`Season ${p}`,emptyCta:"Suggest the first idea",charsLeft:n=>`${n} characters left`,lead:"leading",betHint:"Your bet"});
Object.assign(I18N.mg, {ideasH:"Ho lasa <em class=\"grad\">app</em> manaraka ve ny hevitrao ?",how1:"Atolory",how1t:"Lazao amin’ny fehezanteny roa ny app tsy ananao.",how2:"Apetraho",how2t:"Jeton 3 isan-kerinandro hapetraka amin’ny hevitra tianao.",how3:"Mandresy",how3t:"Amin’ny faran’ny vanim-potoana, amboariko ny hevitra voalohany.",rankSort:"Ny laharana",share:"Zarao",copied:"Voadika ny rohy",pendingTag:"Miandry fanamarinana",buildingTag:"Amboarina",releasedTag:"Navoaka",noTokens:"Lany ny jeton : miverina ny alatsinainy.",seasonOf:p=>`Vanim-potoana ${p}`,emptyCta:"Atolory ny hevitra voalohany",charsLeft:n=>`Litera ${n} sisa`,lead:"eo aloha",betHint:"Ny jetonao"});
Object.assign(I18N.en, { cats: {"Outil":"Tools","Outils":"Tools","Jeu":"Game","Jeux":"Games","Finance":"Finance","Productivité":"Productivity","Santé":"Health","Éducation":"Education","Education":"Education","Photo":"Photo","Musique":"Music","Social":"Social","Utilitaire":"Utility","Utilitaires":"Utilities","Voyage":"Travel","Sport":"Sports","Lifestyle":"Lifestyle","Style de vie":"Lifestyle","Communication":"Communication","Divertissement":"Entertainment","Actualités":"News","Shopping":"Shopping","Cuisine":"Food & Drink","Météo":"Weather","Livres":"Books","Business":"Business","Développeur":"Developer tools"} });
Object.assign(I18N.mg, { cats: {"Outil":"Fitaovana","Outils":"Fitaovana","Jeu":"Lalao","Jeux":"Lalao","Finance":"Vola","Productivité":"Famokarana","Santé":"Fahasalamana","Éducation":"Fanabeazana","Education":"Fanabeazana","Photo":"Sary","Musique":"Mozika","Social":"Fifandraisana","Utilitaire":"Fitaovana","Utilitaires":"Fitaovana","Voyage":"Dia","Sport":"Fanatanjahantena","Lifestyle":"Fomba fiaina","Style de vie":"Fomba fiaina","Communication":"Fifandraisana","Divertissement":"Fialam-boly","Actualités":"Vaovao","Shopping":"Fiantsenana","Cuisine":"Sakafo","Météo":"Toetr’andro","Livres":"Boky","Business":"Raharaham-barotra","Développeur":"Fitaovana mpamorona"} });
Object.assign(I18N.fr, { footerLegal: 'Mentions légales', footerPrivacy: 'Confidentialité', footerTerms: 'Conditions', acceptRules: 'J’accepte les <a href="/conditions#idees" target="_blank">règles du jeu</a> : mon idée pourra être réalisée librement, sans rémunération ni droit sur l’app.' });
Object.assign(I18N.en, { footerLegal: 'Legal notice', footerPrivacy: 'Privacy', footerTerms: 'Terms', acceptRules: 'I accept the <a href="/conditions#idees" target="_blank">game rules</a>: my idea may be freely built, with no payment or rights to the app.' });
Object.assign(I18N.mg, { footerLegal: 'Fampahafantarana ara-dalàna', footerPrivacy: 'Fiarovana ny angona', footerTerms: 'Fepetra', acceptRules: 'Manaiky ny <a href="/conditions#idees" target="_blank">fitsipiky ny lalao</a> aho: azo amboarina malalaka ny hevitro, tsy misy karama na zo amin’ny fampiharana.' });
