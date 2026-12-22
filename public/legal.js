// Pages légales (mentions, confidentialité, conditions) en trois langues. Mises à jour : changer UPDATED.
'use strict';
const LEGAL_UPDATED = '2026-12-22';
const LEGAL_MAIL = 'contact@patrickrazafindravonjy.com';
const LEGAL = {
  fr: {
    nav: { '/mentions-legales': 'Mentions légales', '/confidentialite': 'Confidentialité', '/conditions': 'Conditions d’utilisation' },
    updated: d => `Dernière mise à jour : ${d}`,
    '/mentions-legales': `
<h2>Éditeur</h2><p>RAZ Store (store.patrickrazafindravonjy.com) est édité à titre personnel par Patrick Razafindravonjy, dit Raznir, domicilié à Antananarivo, Madagascar.</p>
<p>Contact : <a href="mailto:${LEGAL_MAIL}">${LEGAL_MAIL}</a></p>
<h2>Directeur de la publication</h2><p>Patrick Razafindravonjy.</p>
<h2>Hébergement</h2><p>Le site est hébergé par Vercel Inc., 440 N Barranca Ave #4133, Covina, CA 91723, États-Unis (vercel.com). La base de données est hébergée par Turso (turso.tech). Les fichiers des applications Android sont hébergés par GitHub, Inc., 88 Colin P. Kelly Jr. Street, San Francisco, CA 94107, États-Unis.</p>
<h2>Propriété intellectuelle</h2><p>Le nom RAZ Store, le logo, le design du site et les applications publiées appartiennent à Patrick Razafindravonjy, sauf mention contraire. Toute reproduction sans autorisation est interdite. Les avis et idées publiés restent sous la responsabilité de leurs auteurs.</p>`,
    '/confidentialite': `
<p>RAZ Store collecte le moins de données possible : pas de compte, pas de publicité, pas de traceur publicitaire. Cette page explique ce qui est collecté, pourquoi, et comment exercer vos droits. Le responsable du traitement est Patrick Razafindravonjy (<a href="mailto:${LEGAL_MAIL}">${LEGAL_MAIL}</a>).</p>
<h2>Ce qui est collecté et pourquoi</h2>
<ul>
<li><b>Adresse IP, sous forme pseudonymisée.</b> Votre adresse IP est transformée par un calcul à sens unique avec une clé secrète. Le résultat sert à n’enregistrer qu’un avis par personne et par app, et à limiter les abus (trop de téléchargements, de signalements ou de propositions). Les compteurs anti-abus sont effacés après 24 heures. Base légale : intérêt légitime (sécurité du service).</li>
<li><b>Avis et signalements.</b> La note, le commentaire et le motif que vous écrivez, avec leur date. Ils sont conservés tant que l’app est publiée. Base légale : intérêt légitime.</li>
<li><b>Idées.</b> Le nom de l’idée, sa description et le prénom que vous choisissez d’indiquer (facultatif), ainsi que les jetons misés. Base légale : exécution des conditions du jeu.</li>
<li><b>Abonnement aux nouvelles versions.</b> Votre adresse e-mail ou l’adresse technique de notification de votre navigateur, et votre langue. Elle sert uniquement à vous prévenir d’une nouvelle version. Une adresse non confirmée est effacée après 3 jours, et chaque e-mail contient un lien de désabonnement. Base légale : votre consentement.</li>
<li><b>Mesure d’audience.</b> Le store compte les pages vues, le site d’où vous venez, le pays, la langue et le type d’appareil, sous forme de totaux par jour. Aucun cookie n’est utilisé, et l’identifiant technique qui évite de compter deux fois le même visiteur est effacé chaque jour. Base légale : intérêt légitime.</li>
<li><b>Téléchargements.</b> Un compteur par jour, par pays et par type d’appareil, sans donnée individuelle.</li>
</ul>
<h2>Cookies et stockage local</h2>
<p>Le store n’utilise que des cookies indispensables à son fonctionnement, ce qui ne nécessite pas de consentement : <b>lang</b> (votre langue, 1 an), <b>dev</b> (identifiant aléatoire de votre appareil pour le jeu des idées, 1 an) et <b>sid</b> (connexion de l’administrateur seulement, 4 heures). Votre navigateur garde aussi votre langue et votre thème dans son stockage local.</p>
<h2>Services tiers</h2>
<ul>
<li><b>Vercel</b> (hébergement, États-Unis) et <b>Turso</b> (base de données) traitent les données ci-dessus pour le compte du store.</li>
<li><b>GitHub</b> héberge les fichiers des applications Android : lorsque vous téléchargez une app, votre navigateur se connecte à GitHub, qui reçoit votre adresse IP.</li>
<li><b>VirusTotal</b> (Google) reçoit les fichiers des applications pour les analyser. Aucune donnée vous concernant ne lui est transmise.</li>
</ul>
<p>Certaines données sont donc traitées aux États-Unis. Ces transferts s’appuient sur les garanties prévues par ces prestataires (cadre de protection des données UE–États-Unis ou clauses contractuelles types).</p>
<h2>Vos droits</h2>
<p>Vous pouvez demander l’accès, la rectification ou la suppression de vos données, ou vous opposer à leur traitement, en écrivant à <a href="mailto:${LEGAL_MAIL}">${LEGAL_MAIL}</a>. Une réponse vous sera donnée sous un mois. Comme le store n’a pas de compte, indiquez de quoi retrouver vos données (l’app concernée, la date, le texte de votre avis ou de votre idée). Vous pouvez aussi saisir la CNIL (France, cnil.fr) ou la CMIL (Madagascar).</p>
<h2>Mineurs</h2><p>Le jeu des idées et l’abonnement par e-mail sont destinés aux personnes de 15 ans et plus. En dessous, demandez l’accord d’un parent.</p>
<h2>Applications publiées</h2><p>Chaque application a son propre fonctionnement et, si elle traite des données, sa propre politique de confidentialité, indiquée sur sa fiche.</p>`,
    '/conditions': `
<p>En utilisant RAZ Store, vous acceptez les conditions ci-dessous.</p>
<h2>Le service</h2><p>RAZ Store permet de découvrir et de télécharger gratuitement les applications créées par Patrick Razafindravonjy. Le store peut évoluer, être interrompu ou retirer une application à tout moment.</p>
<h2>Applications sans garantie</h2><p>Chaque fichier est signé et analysé par antivirus avant publication, mais aucune analyse n’est infaillible. Les applications sont fournies gratuitement, « en l’état », sans garantie de fonctionnement ni d’adaptation à un usage particulier. Dans les limites permises par la loi, l’éditeur n’est pas responsable des dommages liés à leur utilisation. Les estimations fournies par une app (par exemple financières) ne constituent pas un conseil professionnel.</p>
<h2>Avis et signalements</h2><p>Vos avis doivent être honnêtes et respectueux. Sont interdits : les propos injurieux, haineux ou diffamatoires, la publicité, les liens douteux et les données personnelles de tiers. Les avis avec commentaire peuvent être relus avant publication, et l’éditeur peut refuser, masquer ou supprimer tout contenu qui ne respecte pas ces règles. Vous restez responsable de ce que vous publiez.</p>
<h2 id="idees">Règles du jeu des idées</h2>
<ul>
<li>Le jeu est gratuit et sans obligation d’achat. Les jetons n’ont aucune valeur et ne peuvent être ni achetés, ni vendus, ni échangés.</li>
<li>Chaque appareil reçoit 3 jetons par semaine. Tricher (plusieurs appareils, robots, achats de votes) peut entraîner l’annulation des jetons ou le retrait d’une idée.</li>
<li>Chaque idée est relue avant publication. L’éditeur peut la refuser, la modifier légèrement (orthographe, longueur) ou la retirer.</li>
<li>Une saison dure 3 mois. L’idée en tête à la fin d’une saison est candidate à la réalisation, mais l’éditeur reste libre de choisir, de reporter ou de ne réaliser aucune idée.</li>
<li><b>En proposant une idée, vous acceptez qu’elle puisse être réalisée librement, en tout ou en partie, par l’éditeur ou par d’autres, sans rémunération, sans contrepartie et sans aucun droit sur l’application qui en résulterait.</b> Vous garantissez que l’idée ne reprend pas un secret ou une création qui appartient à quelqu’un d’autre. Votre seule récompense est la mention, si vous le souhaitez, de votre prénom sur la fiche de l’app.</li>
<li>N’envoyez pas d’idée que vous voulez garder confidentielle ou protéger.</li>
</ul>
<h2>Droit applicable</h2><p>Ces conditions sont soumises au droit malgache, sans priver les consommateurs résidant dans l’Union européenne de la protection que leur accorde la loi de leur pays. En cas de désaccord, écrivez d’abord à <a href="mailto:${LEGAL_MAIL}">${LEGAL_MAIL}</a> pour trouver une solution amiable.</p>`
  },
  en: {
    nav: { '/mentions-legales': 'Legal notice', '/confidentialite': 'Privacy', '/conditions': 'Terms of use' },
    updated: d => `Last updated: ${d}`,
    '/mentions-legales': `
<h2>Publisher</h2><p>RAZ Store (store.patrickrazafindravonjy.com) is published in a personal capacity by Patrick Razafindravonjy, known as Raznir, based in Antananarivo, Madagascar.</p>
<p>Contact: <a href="mailto:${LEGAL_MAIL}">${LEGAL_MAIL}</a></p>
<h2>Publication director</h2><p>Patrick Razafindravonjy.</p>
<h2>Hosting</h2><p>The site is hosted by Vercel Inc., 440 N Barranca Ave #4133, Covina, CA 91723, United States (vercel.com). The database is hosted by Turso (turso.tech). Android app files are hosted by GitHub, Inc., 88 Colin P. Kelly Jr. Street, San Francisco, CA 94107, United States.</p>
<h2>Intellectual property</h2><p>The RAZ Store name, logo, site design and published apps belong to Patrick Razafindravonjy unless stated otherwise. Any reproduction without permission is prohibited. Published reviews and ideas remain the responsibility of their authors.</p>`,
    '/confidentialite': `
<p>RAZ Store collects as little data as possible: no account, no ads, no advertising trackers. This page explains what is collected, why, and how to exercise your rights. The data controller is Patrick Razafindravonjy (<a href="mailto:${LEGAL_MAIL}">${LEGAL_MAIL}</a>).</p>
<h2>What is collected and why</h2>
<ul>
<li><b>IP address, in pseudonymised form.</b> Your IP address goes through a one-way calculation with a secret key. The result is used to record only one review per person and per app, and to limit abuse (too many downloads, reports or suggestions). Anti-abuse counters are deleted after 24 hours. Legal basis: legitimate interest (service security).</li>
<li><b>Reviews and reports.</b> The rating, comment and reason you write, with their date. They are kept as long as the app is published. Legal basis: legitimate interest.</li>
<li><b>Ideas.</b> The idea’s name, its description and the first name you choose to give (optional), plus the tokens placed. Legal basis: performance of the game rules.</li>
<li><b>New-version subscriptions.</b> Your email address or your browser’s technical notification address, and your language. It is only used to tell you about a new version. An unconfirmed address is deleted after 3 days, and every email contains an unsubscribe link. Legal basis: your consent.</li>
<li><b>Audience measurement.</b> The store counts page views, the site you came from, the country, the language and the device type, as daily totals. No cookie is used, and the technical identifier that avoids counting the same visitor twice is deleted every day. Legal basis: legitimate interest.</li>
<li><b>Downloads.</b> A counter per day, country and device type, with no individual data.</li>
</ul>
<h2>Cookies and local storage</h2>
<p>The store only uses cookies that are essential to how it works, which do not require consent: <b>lang</b> (your language, 1 year), <b>dev</b> (a random identifier for your device in the ideas game, 1 year) and <b>sid</b> (administrator login only, 4 hours). Your browser also keeps your language and theme in its local storage.</p>
<h2>Third-party services</h2>
<ul>
<li><b>Vercel</b> (hosting, United States) and <b>Turso</b> (database) process the data above on behalf of the store.</li>
<li><b>GitHub</b> hosts Android app files: when you download an app, your browser connects to GitHub, which receives your IP address.</li>
<li><b>VirusTotal</b> (Google) receives app files to scan them. No data about you is sent to it.</li>
</ul>
<p>Some data is therefore processed in the United States. These transfers rely on the safeguards offered by these providers (EU–US Data Privacy Framework or standard contractual clauses).</p>
<h2>Your rights</h2>
<p>You can ask to access, correct or delete your data, or object to its processing, by writing to <a href="mailto:${LEGAL_MAIL}">${LEGAL_MAIL}</a>. You will get an answer within one month. Since the store has no accounts, include what helps find your data (the app, the date, the text of your review or idea). You can also contact the CNIL (France, cnil.fr) or the CMIL (Madagascar).</p>
<h2>Minors</h2><p>The ideas game and email subscriptions are intended for people aged 15 and over. If you are younger, ask a parent for permission.</p>
<h2>Published apps</h2><p>Each app works on its own and, if it processes data, has its own privacy policy, linked from its page.</p>`,
    '/conditions': `
<p>By using RAZ Store, you accept the terms below.</p>
<h2>The service</h2><p>RAZ Store lets you discover and download, for free, the apps created by Patrick Razafindravonjy. The store may change, stop, or remove an app at any time.</p>
<h2>Apps without warranty</h2><p>Every file is signed and scanned by antivirus before release, but no scan is infallible. Apps are provided free of charge, “as is”, with no warranty that they will work or suit a particular purpose. To the extent permitted by law, the publisher is not liable for damage linked to their use. Estimates given by an app (financial ones, for example) are not professional advice.</p>
<h2>Reviews and reports</h2><p>Your reviews must be honest and respectful. Insulting, hateful or defamatory content, advertising, dubious links and other people’s personal data are not allowed. Reviews with a comment may be checked before publication, and the publisher may refuse, hide or delete any content that breaks these rules. You remain responsible for what you publish.</p>
<h2 id="idees">Ideas game rules</h2>
<ul>
<li>The game is free with no purchase required. Tokens have no value and cannot be bought, sold or exchanged.</li>
<li>Each device gets 3 tokens per week. Cheating (several devices, bots, buying votes) may lead to tokens being cancelled or an idea being removed.</li>
<li>Every idea is reviewed before publication. The publisher may refuse it, edit it slightly (spelling, length) or remove it.</li>
<li>A season lasts 3 months. The idea on top at the end of a season becomes a candidate to be built, but the publisher remains free to choose, postpone or build no idea at all.</li>
<li><b>By suggesting an idea, you agree that it may be freely built, in whole or in part, by the publisher or by others, without payment, without compensation and without any right to the resulting app.</b> You confirm that the idea does not use a secret or a creation that belongs to someone else. Your only reward is, if you wish, your first name shown on the app’s page.</li>
<li>Do not send an idea you want to keep confidential or protect.</li>
</ul>
<h2>Governing law</h2><p>These terms are governed by Malagasy law, without depriving consumers living in the European Union of the protection their own country’s law gives them. In case of disagreement, first write to <a href="mailto:${LEGAL_MAIL}">${LEGAL_MAIL}</a> to find an amicable solution.</p>`
  },
  mg: {
    nav: { '/mentions-legales': 'Fampahafantarana ara-dalàna', '/confidentialite': 'Fiarovana ny angona', '/conditions': 'Fepetra fampiasana' },
    updated: d => `Nohavaozina farany: ${d}`,
    '/mentions-legales': `
<h2>Mpamoaka</h2><p>Ny RAZ Store (store.patrickrazafindravonjy.com) dia avoakan’i Patrick Razafindravonjy, fantatra amin’ny anarana hoe Raznir, amin’ny anarany manokana, monina any Antananarivo, Madagasikara.</p>
<p>Fifandraisana: <a href="mailto:${LEGAL_MAIL}">${LEGAL_MAIL}</a></p>
<h2>Tompon’andraikitra amin’ny famoahana</h2><p>Patrick Razafindravonjy.</p>
<h2>Fampiantranoana</h2><p>Ny Vercel Inc., 440 N Barranca Ave #4133, Covina, CA 91723, Etazonia (vercel.com) no mampiantrano ny tranonkala. Ny Turso (turso.tech) no mampiantrano ny tahiry angona. Ny GitHub, Inc., 88 Colin P. Kelly Jr. Street, San Francisco, CA 94107, Etazonia no mampiantrano ny rakitra fampiharana Android.</p>
<h2>Zon’ny mpamorona</h2><p>An’i Patrick Razafindravonjy ny anarana RAZ Store, ny sary famantarana, ny endriky ny tranonkala ary ny fampiharana navoaka, raha tsy misy filazana hafa. Voarara ny fandikana tsy misy alalana. Ny mpanoratra azy no tompon’andraikitra amin’ny hevitra sy ny soso-kevitra navoaka.</p>`,
    '/confidentialite': `
<p>Angona vitsy indrindra no angonin’ny RAZ Store: tsy misy kaonty, tsy misy dokam-barotra, tsy misy mpanara-maso ho an’ny dokam-barotra. Hazavain’ity pejy ity izay angonina, ny antony, ary ny fomba hampiharana ny zonao. Ny tompon’andraikitra amin’ny fikarakarana dia i Patrick Razafindravonjy (<a href="mailto:${LEGAL_MAIL}">${LEGAL_MAIL}</a>).</p>
<h2>Izay angonina sy ny antony</h2>
<ul>
<li><b>Adiresy IP, miafina.</b> Ovaina amin’ny kajy tokana lalana miaraka amin’ny lakile miafina ny adiresy IP-nao. Ny vokany dia ampiasaina mba handraisana hevitra iray monja isaky ny olona sy isaky ny fampiharana, ary hametrahana fetra amin’ny fanararaotana (fampidinana, tatitra na soso-kevitra be loatra). Voafafa afaka 24 ora ireo mpanisa fiarovana ireo. Fototra ara-dalàna: tombontsoa ara-dalàna (fiarovana ny tolotra).</li>
<li><b>Hevitra sy tatitra.</b> Ny naoty, ny fanamarihana ary ny antony soratanao, miaraka amin’ny daty. Tehirizina mandritra ny fotoana ahavoaoka ny fampiharana izy ireo. Fototra ara-dalàna: tombontsoa ara-dalàna.</li>
<li><b>Soso-kevitra.</b> Ny anaran’ny hevitra, ny famaritana azy ary ny anarana omenao (tsy voatery), ary ny jeton napetraka. Fototra ara-dalàna: fampiharana ny fitsipiky ny lalao.</li>
<li><b>Famandrihana dikan-teny vaovao.</b> Ny adiresy mailakao na ny adiresy teknikan’ny fampandrenesana ao amin’ny navigateur-nao, ary ny fiteninao. Ampiasaina hampandrenesana anao momba ny dikan-teny vaovao fotsiny izany. Voafafa afaka 3 andro ny adiresy tsy voamafy, ary misy rohy hialana amin’ny famandrihana ny mailaka tsirairay. Fototra ara-dalàna: ny fanekenao.</li>
<li><b>Fandrefesana ny mpitsidika.</b> Isain’ny store ny pejy jerena, ny tranonkala niaviana, ny firenena, ny fiteny ary ny karazana fitaovana, amin’ny endrika totaly isan’andro. Tsy misy cookie ampiasaina, ary voafafa isan’andro ny famantarana teknika misoroka ny fanisana mpitsidika iray indroa. Fototra ara-dalàna: tombontsoa ara-dalàna.</li>
<li><b>Fampidinana.</b> Mpanisa isan’andro, isaky ny firenena sy isaky ny karazana fitaovana, tsy misy angona manokana.</li>
</ul>
<h2>Cookies sy fitehirizana eo an-toerana</h2>
<p>Cookies ilaina tsy maintsy amin’ny fiasany ihany no ampiasain’ny store, ka tsy mila fanekena: <b>lang</b> (ny fiteninao, 1 taona), <b>dev</b> (famantarana kisendrasendra ho an’ny fitaovanao amin’ny lalao hevitra, 1 taona) ary <b>sid</b> (fidiran’ny mpitantana ihany, 4 ora). Tehirizin’ny navigateur-nao ihany koa ny fiteninao sy ny endrika tianao.</p>
<h2>Tolotra ivelany</h2>
<ul>
<li><b>Vercel</b> (fampiantranoana, Etazonia) sy <b>Turso</b> (tahiry angona) no mikarakara ireo angona voalaza etsy ambony ho an’ny store.</li>
<li><b>GitHub</b> no mampiantrano ny rakitra fampiharana Android: rehefa mampidina fampiharana ianao dia mifandray amin’ny GitHub ny navigateur-nao, ary mahazo ny adiresy IP-nao izy.</li>
<li><b>VirusTotal</b> (Google) no mandray ny rakitra fampiharana mba hanadihadiana azy. Tsy misy angona momba anao alefa aminy.</li>
</ul>
<p>Misy angona sasany àry karakaraina any Etazonia. Miankina amin’ny fiarovana omen’ireo mpanome tolotra ireo ny famindrana (Data Privacy Framework UE–Etazonia na fehezan-dalàna ara-pifanekena mahazatra).</p>
<h2>Ny zonao</h2>
<p>Afaka mangataka ny hijery, hanitsy na hamafa ny angonao ianao, na handà ny fikarakarana azy, amin’ny fanoratana amin’ny <a href="mailto:${LEGAL_MAIL}">${LEGAL_MAIL}</a>. Hovaliana ao anatin’ny iray volana ianao. Satria tsy misy kaonty ny store, lazao izay manampy hahitana ny angonao (ny fampiharana, ny daty, ny lahatsoratry ny hevitrao na ny soso-kevitrao). Afaka mifandray amin’ny CMIL (Madagasikara) na ny CNIL (Frantsa, cnil.fr) ihany koa ianao.</p>
<h2>Zaza tsy ampy taona</h2><p>Natao ho an’ny olona 15 taona no mihoatra ny lalao hevitra sy ny famandrihana amin’ny mailaka. Raha latsaky ny izany ianao, angataho ny alalan’ny ray aman-dreny.</p>
<h2>Fampiharana navoaka</h2><p>Samy manana ny fomba fiasany ny fampiharana tsirairay ary, raha mikarakara angona izy, manana ny politikany manokana momba ny fiarovana ny angona, voalaza ao amin’ny pejiny.</p>`,
    '/conditions': `
<p>Amin’ny fampiasana ny RAZ Store dia manaiky ireo fepetra etsy ambany ianao.</p>
<h2>Ny tolotra</h2><p>Ahafahana mahita sy mampidina maimaimpoana ireo fampiharana noforonin’i Patrick Razafindravonjy ny RAZ Store. Mety hiova, hijanona na hanala fampiharana amin’ny fotoana rehetra ny store.</p>
<h2>Fampiharana tsy misy antoka</h2><p>Voasonia sy nojerena antivirus alohan’ny famoahana ny rakitra tsirairay, saingy tsy misy fanadihadiana tsy mety diso. Omena maimaimpoana ny fampiharana, “araka izay misy azy”, tsy misy antoka fa handeha tsara na hifanaraka amin’ny filana manokana. Araka izay avelan’ny lalàna, tsy tompon’andraikitra amin’ny fahavoazana mifandraika amin’ny fampiasana azy ny mpamoaka. Ny tombana omen’ny fampiharana (ara-bola, ohatra) dia tsy torohevitra matihanina.</p>
<h2>Hevitra sy tatitra</h2><p>Tsy maintsy marina sy manaja ny hafa ny hevitrao. Voarara: ny teny maharatsy, mankahala na manala baraka, ny dokam-barotra, ny rohy mampiahiahy ary ny angona manokan’ny olon-kafa. Mety hojerena alohan’ny famoahana ny hevitra misy fanamarihana, ary afaka mandà, manafina na mamafa izay votoaty tsy manaja ireo fitsipika ireo ny mpamoaka. Ianao no tompon’andraikitra amin’izay avoakanao.</p>
<h2 id="idees">Fitsipiky ny lalao hevitra</h2>
<ul>
<li>Maimaimpoana ny lalao ary tsy mila fividianana. Tsy manan-danja ara-bola ny jeton ary tsy azo vidiana, amidy na takalozina.</li>
<li>Mahazo jeton 3 isan-kerinandro ny fitaovana tsirairay. Ny fisolokiana (fitaovana maromaro, robot, fividianana vato) dia mety hiteraka ny fanafoanana ny jeton na ny fanesorana hevitra.</li>
<li>Jerena alohan’ny famoahana ny hevitra tsirairay. Afaka mandà azy, manitsy kely azy (tsipelina, halavana) na manala azy ny mpamoaka.</li>
<li>Maharitra 3 volana ny vanim-potoana. Ny hevitra eo aloha amin’ny faran’ny vanim-potoana no kandida hamboarina, saingy malalaka hisafidy, hanemotra na tsy hanamboatra hevitra mihitsy ny mpamoaka.</li>
<li><b>Amin’ny fanolorana hevitra dia manaiky ianao fa azo amboarina malalaka izany, manontolo na ampahany, ataon’ny mpamoaka na olon-kafa, tsy misy karama, tsy misy tambiny ary tsy misy zo amin’ny fampiharana mety ho vokany.</b> Manamafy ianao fa tsy maka tsiambaratelo na zavatra noforonina an’olon-kafa ilay hevitra. Ny valisoa tokana ho anao dia ny fanononana ny anaranao ao amin’ny pejin’ny fampiharana, raha tianao.</li>
<li>Aza mandefa hevitra tianao hotehirizina ho tsiambaratelo na hiarovana.</li>
</ul>
<h2>Lalàna mihatra</h2><p>Ny lalàna malagasy no mifehy ireo fepetra ireo, nefa tsy manaisotra ny fiarovana omen’ny lalàna any amin’ny fireneny ho an’ny mpanjifa monina ao amin’ny Vondrona Eoropeana. Raha misy tsy fifanarahana, soraty aloha ny <a href="mailto:${LEGAL_MAIL}">${LEGAL_MAIL}</a> mba hahitana vahaolana am-pilaminana.</p>`
  }
};
async function legalPage() {
  const L = LEGAL[LANG] || LEGAL.fr, p = location.pathname;
  view.innerHTML = `<section class="legal"><nav class="legal-nav">${Object.entries(L.nav).map(([u, n]) => `<a href="${u}" ${u === p ? 'aria-current="page"' : ''}>${n}</a>`).join('')}</nav>
    <h1>${L.nav[p]}</h1><p class="muted">${L.updated(new Date(LEGAL_UPDATED).toLocaleDateString(LANG === 'mg' ? 'fr-FR' : LANG, { dateStyle: 'long' }))}</p><div class="legal-body">${L[p]}</div></section>`;
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
}
