/* POST /api/yousign-webhook?secret=<YOUSIGN_WEBHOOK_SECRET> — retour de Yousign.
 *
 * À déclarer dans l'espace Yousign (Développeurs > Webhooks) avec l'URL
 *   https://<votre-site>/api/yousign-webhook?secret=<la valeur de YOUSIGN_WEBHOOK_SECRET>
 * et les événements : signature_request.done, signature_request.declined, signature_request.expired.
 *
 * Quand le client a signé : la fiche Prospects passe à « Contrat signé », l'équipe est
 * prévenue et le client reçoit la liste des pièces à préparer.
 */
import { gerer, json, ErreurHttp, lireCorps, egaliteConstante } from './lib/auth.js';
import { lister, modifier, formuleTexte, airtableConfigure, TABLES } from './lib/airtable.js';
import { envoyerMail, adresseNotificationInterne } from './lib/smtp.js';
import { formaliteParCode } from './lib/catalogue.js';
import { enveloppe, tableau, liste, echapper } from './lib/mails-souscription.js';

const STATUTS = {
  'signature_request.done': 'Contrat signé',
  'signature_request.declined': 'Contrat refusé',
  'signature_request.expired': 'Contrat expiré'
};

export default gerer(async (request) => {
  if (request.method !== 'POST') throw new ErreurHttp(405, 'methode', 'Méthode non autorisée.');
  const secret = process.env.YOUSIGN_WEBHOOK_SECRET || '';
  const fourni = new URL(request.url).searchParams.get('secret') || '';
  if (!secret || !egaliteConstante(fourni, secret)) throw new ErreurHttp(401, 'secret', 'Non autorisé.');

  const corps = await lireCorps(request);
  const statut = STATUTS[corps.event_name];
  const idSignature = corps.data && corps.data.signature_request && corps.data.signature_request.id;
  if (!statut || !idSignature) return json({ ok: true, ignore: true });
  if (!airtableConfigure()) return json({ ok: false, raison: 'Airtable non configuré' });

  let fiche;
  try {
    [fiche] = await lister(TABLES.prospects(), { formule: `{Signature ID}=${formuleTexte(idSignature)}`, maxRecords: 1 });
  } catch (e) {
    console.error('[yousign-webhook] recherche Airtable :', e.message);
    return json({ ok: false });
  }
  if (!fiche) return json({ ok: true, introuvable: true });

  const maj = { Statut: statut };
  if (statut === 'Contrat signé') maj['Signé le'] = new Date().toISOString();
  await modifier(TABLES.prospects(), fiche.id, maj);

  const f = fiche.fields || {};
  const interne = adresseNotificationInterne();
  if (interne) {
    await envoyerMail({
      to: interne,
      subject: `${statut} — ${f['Société'] || f.Nom} (${f['Référence'] || idSignature})`,
      text: `${statut}\nSociété : ${f['Société'] || '—'}\nFormalité : ${f.Besoin || '—'}\nContact : ${f.Nom || '—'} ${f['E-mail'] || ''}`,
      html: enveloppe(statut, tableau([['Société', echapper(f['Société'] || '—')], ['Dossier', echapper(f.Besoin || '—')], ['Contact', `${echapper(f.Nom || '—')} — ${echapper(f['E-mail'] || '')}`], ['Référence', echapper(f['Référence'] || idSignature)]]))
    });
  }

  if (statut === 'Contrat signé' && f['E-mail']) {
    const formalite = formaliteParCode(f['Code formalité']);
    await envoyerMail({
      to: f['E-mail'],
      subject: 'Contrat signé — prochaine étape — FORMALYS CONSEIL',
      text: `Bonjour,\n\nMerci : votre contrat est signé. Nous revenons vers vous sous 24 h ouvrées pour organiser la transmission sécurisée de vos pièces.${formalite ? '\n\nPièces à préparer :\n- ' + formalite.pieces.join('\n- ') : ''}\n\nL'équipe FORMALYS CONSEIL`,
      html: enveloppe('Votre contrat est signé',
        '<p style="margin:0 0 16px;">Merci, nous pouvons démarrer. Nous revenons vers vous <strong>sous 24&nbsp;h ouvrées</strong> pour organiser la transmission sécurisée de vos pièces.</p>' +
        (formalite ? `<p style="margin:0 0 6px;">Pièces à préparer :</p>${liste(formalite.pieces)}` : '') +
        '<p style="margin:16px 0 0;">L’équipe FORMALYS CONSEIL</p>')
    });
  }
  return json({ ok: true });
});

export const config = { path: '/api/yousign-webhook' };
