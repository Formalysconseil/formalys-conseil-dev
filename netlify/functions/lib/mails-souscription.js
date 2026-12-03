/* Gabarits d'e-mails du parcours de souscription (même charte que demande-demo.js). */
const OR = '#9c7a3c', TEXTE = '#1f2430', TEXTE_2 = '#5a6072', FILET = '#e7e4dd';

export const echapper = (v) => String(v == null ? '' : v)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function enveloppe(titre, corpsHtml) {
  return `
    <div style="font-family:Georgia,'Times New Roman',serif;background:#f7f5f1;padding:32px 16px;">
      <table role="presentation" style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid ${FILET};border-radius:8px;overflow:hidden;">
        <tr><td style="padding:24px 32px;border-bottom:2px solid ${OR};">
          <span style="font-size:18px;letter-spacing:1px;color:${TEXTE};font-weight:bold;">FORMALYS</span>
          <span style="font-size:11px;letter-spacing:2px;color:${TEXTE_2};text-transform:uppercase;margin-left:8px;">Conseil</span>
        </td></tr>
        <tr><td style="padding:28px 32px;font-family:Helvetica,Arial,sans-serif;color:${TEXTE};font-size:14px;line-height:1.6;">
          <h1 style="font-size:17px;margin:0 0 20px;font-weight:600;">${titre}</h1>
          ${corpsHtml}
        </td></tr>
        <tr><td style="padding:16px 32px;background:#faf9f6;border-top:1px solid ${FILET};font-family:Helvetica,Arial,sans-serif;font-size:11px;color:${TEXTE_2};">
          <a href="https://formalysconseil.fr" style="color:#48566f;text-decoration:none;">FORMALYS CONSEIL — SAS au capital de 1&nbsp;000&nbsp;€ — SIREN 104&nbsp;941&nbsp;323 — RCS Paris<br>173&nbsp;rue de Courcelles, 75017&nbsp;Paris</a>
        </td></tr>
      </table>
    </div>`;
}

export const tableau = (lignes) => `<table role="presentation" style="width:100%;border-collapse:collapse;margin:0 0 16px;">${lignes.map(([e, v]) =>
  `<tr><td style="padding:6px 12px 6px 0;font-size:13px;color:${TEXTE_2};white-space:nowrap;vertical-align:top;">${echapper(e)}</td><td style="padding:6px 0;font-size:13px;color:${TEXTE};">${v}</td></tr>`).join('')}</table>`;

export const liste = (elements) => `<ul style="margin:0 0 16px;padding-left:20px;">${elements.map((e) => `<li style="margin-bottom:4px;">${echapper(e)}</li>`).join('')}</ul>`;
