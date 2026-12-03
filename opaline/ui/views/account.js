import * as api from '../api.js';
import { state, emit, who, official } from '../state.js';
import { MOJANG_PENDING, SKIN_LOCKED } from '../data.js';
import { renderPlaytime } from './playtime.js';
import { skinViewer } from './skin3d.js';
import { $, $$, esc, toast, copy, headHtml, hydrateHeads, LS } from '../util.js';

export async function refreshAuth() {
  try { state.auth = await api.authStatus(); } catch (e) { toast(api.errMsg(e)); }
  emit('auth');
}

// ---- rendu d'un skin / d'une cape depuis la texture (PNG 64×64 ou 64×32) ----
function skinCanvas(dataUrl, slim, scale) {
  const c = document.createElement('canvas'); c.width = 16; c.height = 32; c.style.width = 16 * scale + 'px'; c.style.height = 32 * scale + 'px'; c.setAttribute('role', 'img'); c.setAttribute('aria-label', `Aperçu du skin, bras ${slim ? 'fins' : 'classiques'}`);
  const img = new Image();
  img.onload = () => {
    const g = c.getContext('2d'), a = slim ? 3 : 4, old = img.height === 32; g.imageSmoothingEnabled = false;
    const D = (sx, sy, w, h, dx, dy, flip) => { if (flip) { g.save(); g.translate(dx + w, dy); g.scale(-1, 1); g.drawImage(img, sx, sy, w, h, 0, 0, w, h); g.restore(); } else g.drawImage(img, sx, sy, w, h, dx, dy, w, h); };
    D(8, 8, 8, 8, 4, 0); D(20, 20, 8, 12, 4, 8); D(44, 20, a, 12, 4 - a, 8); D(4, 20, 4, 12, 4, 20);
    if (old) { D(44, 20, a, 12, 12, 8, true); D(4, 20, 4, 12, 8, 20, true); } else { D(36, 52, a, 12, 12, 8); D(20, 52, 4, 12, 8, 20); }
    D(40, 8, 8, 8, 4, 0);
    if (!old) { D(20, 36, 8, 12, 4, 8); D(44, 36, a, 12, 4 - a, 8); D(52, 52, a, 12, 12, 8); D(4, 36, 4, 12, 4, 20); D(4, 52, 4, 12, 8, 20); }
  };
  img.src = dataUrl; return c;
}
// Aperçu 3D (repli 2D si WebGL est indisponible).
function showSkin(host, dataUrl, slim, name, scale) {
  const v = skinViewer(host);
  if (v) return v.set(dataUrl, slim, name);
  host.replaceChildren(...(dataUrl ? [skinCanvas(dataUrl, slim, scale)] : []));
}
function capeCanvas(url) {
  const c = document.createElement('canvas'); c.width = 10; c.height = 16; c.className = 'capeimg'; c.style.cssText = 'width:20px;height:32px;border-radius:4px;border:1px solid var(--line)'; c.setAttribute('aria-hidden', 'true');
  const img = new Image(); img.onload = () => { const g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.drawImage(img, 1, 1, 10, 16, 0, 0, 10, 16); }; img.src = url; return c;
}

let skins = [], capes = [], confirmDel = null, pending = null, pendingUrl = null, impModel = 'classic';

function renderSkins() {
  $('#skinCards').innerHTML = skins.map((k) => {
    const n = esc(k.name);
    return `<article class="card sk" data-id="${esc(k.id)}">${k.active ? '<span class="pill sk-b">Actif</span>' : ''}
     <div class="skp" data-skin="${esc(k.id)}"></div>
     <input class="skn" value="${n}" aria-label="Nom du skin ${n}" maxlength="24">
     <div class="seg sm" role="radiogroup" aria-label="Bras de ${n}">${[['classic', 'Classiques'], ['slim', 'Fins']].map(([m, l]) => `<button role="radio" aria-checked="${k.model === m}" data-a="model" data-m="${m}">${l}</button>`).join('')}</div>
     ${confirmDel === k.id ? `<p class="xs" role="alert">Supprimer « ${n} » ?</p><div class="acts2"><button class="btn sm" data-a="no">Annuler</button><button class="btn sm danger" data-a="yes">Confirmer</button></div>`
      : `<div class="acts2"><button class="btn sm primary" data-a="apply" ${k.active ? 'disabled' : ''}>Appliquer</button><button class="btn sm" data-a="ren">Renommer</button><button class="btn sm" data-a="del" ${k.active ? 'disabled' : ''} aria-label="Supprimer ${n}">Supprimer</button></div>`}</article>`;
  }).join('');
  skins.forEach((k) => $(`[data-skin="${CSS.escape(k.id)}"]`)?.append(skinCanvas(k.dataUrl, k.model === 'slim', 4)));
  const a = skins.find((k) => k.active);
  showSkin($('#fullSkin'), a?.dataUrl, a?.model === 'slim', a?.name, 7);
}
function renderCapes() {
  const none = !capes.some((c) => c.active);
  $('#capes').innerHTML = `<label class="opt"><input type="radio" name="cape" value="" ${none ? 'checked' : ''}><span style="width:20px;height:32px" aria-hidden="true"></span><span>Aucune</span></label>`
    + capes.map((c) => `<label class="opt"><input type="radio" name="cape" value="${esc(c.id)}" ${c.active ? 'checked' : ''}><span data-cape="${esc(c.id)}"></span><span>${esc(c.alias)}</span></label>`).join('');
  capes.forEach((c) => $(`[data-cape="${CSS.escape(c.id)}"]`)?.append(capeCanvas(c.url)));
}
async function loadWardrobe() {
  try { skins = await api.skinsList(); } catch (e) { skins = []; toast(api.errMsg(e)); }
  try { capes = await api.capesList(); } catch { capes = []; }
  renderSkins(); renderCapes();
}

// Mode officiel : pas de jeton, donc ni cape ni changement de skin ; le skin du pseudo saisi est affiché (lecture seule).
async function renderOfficial(pr) {
  $('#accPill').textContent = 'Via le Launcher Minecraft';
  $('#accName').textContent = pr?.name || 'Pseudo non renseigné'; $('#accUuid').textContent = pr?.uuid || '—';
  $('#accAvatar').innerHTML = pr ? headHtml(pr.name, pr.uuid, 56) : ''; hydrateHeads($('#accAvatar'));
  $('#btnLogout').hidden = true; $('#btnLoginAcc').hidden = false; $('#accPseudo').hidden = false; $('#accMcName').value = pr?.name || '';
  $('#capeCard').hidden = true; $('#wardrobe').hidden = true; $('#wrOff').hidden = false; $('#wrOff').innerHTML = `${esc(SKIN_LOCKED)} <button class="btn sm primary" data-go="login" style="margin-left:8px">Se connecter</button>`;
  $('#sessionList').innerHTML = `<li class="row"><span class="mute">Compte Microsoft</span><span>Géré par le Launcher Minecraft</span></li>
   ${state.auth.mojangPending ? `<li class="row"><span class="mute">Mojang</span><span style="color:var(--warn);font-weight:700">${esc(MOJANG_PENDING)}</span></li>` : ''}`;
  let skin = null;
  if (pr) { try { skin = await api.identitySkin(); } catch { /* skin indisponible : aperçu vide */ } }
  showSkin($('#fullSkin'), skin?.dataUrl, skin?.model === 'slim', pr?.name, 7);
}

export async function renderAccount() {
  renderPlaytime();
  const pr = who();
  if (official()) return renderOfficial(pr);
  if (!pr) return;
  $('#accPill').textContent = 'Connecté avec Microsoft';
  $('#btnLogout').hidden = false; $('#btnLoginAcc').hidden = true; $('#accPseudo').hidden = true;
  $('#capeCard').hidden = false; $('#wardrobe').hidden = false; $('#wrOff').hidden = true;
  $('#accName').textContent = pr.name; $('#accUuid').textContent = pr.uuid;
  $('#accAvatar').innerHTML = headHtml(pr.name, pr.uuid, 56); hydrateHeads($('#accAvatar'));
  $('#sessionList').innerHTML = `<li class="row"><span class="mute">Compte Microsoft</span><span class="ok">Connecté</span></li>
   <li class="row"><span class="mute">Connexion mémorisée</span><span>${state.settings?.noRemember ? 'Non (sur ce PC)' : 'Oui'}</span></li>
   ${state.auth.warning ? `<li class="row"><span class="mute">Avertissement</span><span style="color:var(--warn);font-weight:700">${esc(state.auth.warning)}</span></li>` : ''}`;
  await loadWardrobe();
}

// Aperçu du skin choisi, à la place du nom du fichier.
function impPreview(url) {
  pendingUrl = url; $('#impPrev').hidden = !url;
  if (url) showSkin($('#impPrev'), url, impModel === 'slim', 'Skin à importer', 5);
}
function skinFile(f) {
  if (!f) return;
  const refuse = (msg, t) => { pending = null; impPreview(null); $('#dropMsg').textContent = msg; toast(t); };
  if (f.type !== 'image/png') return refuse('Format refusé : PNG uniquement.', 'Fichier refusé : PNG requis');
  // data: et pas blob: : la CSP de l'application n'autorise pas blob: pour les images (le chargement échouait en silence)
  const im = new Image();
  im.onload = () => {
    if (!(im.width === 64 && (im.height === 64 || im.height === 32))) return refuse(`Image de ${im.width}×${im.height} : 64×64 requis.`, 'Dimensions invalides');
    pending = f; impPreview(im.src); $('#dropMsg').textContent = 'Glisse un autre PNG pour changer'; toast('Skin prêt à importer');
  };
  im.onerror = () => refuse('Image illisible.', 'Image illisible');
  b64(f).then((d) => { im.src = 'data:image/png;base64,' + d; }, im.onerror);
}
const b64 = (f) => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = ko; r.readAsDataURL(f); });

// ---- connexion ----
let expTimer = null, attempt = null;
const loginMsg = (t) => { const m = $('#loginMsg'); m.hidden = !t; m.textContent = t || ''; };
export function renderLogin() {
  const nc = state.auth.state === 'notConfigured';
  $('#btnLogin').disabled = nc; $('#btnDevice').disabled = nc;
  loginMsg(nc ? 'La connexion Microsoft n’est pas configurée dans cette version d’Opaline.' : state.auth.mojangPending ? MOJANG_PENDING : '');
  if (state.auth.identity && !$('#mcName').value) $('#mcName').value = state.auth.identity.name;
  $('#keepLogin').checked = !state.settings?.noRemember;
}
function stopLogin() { clearInterval(expTimer); $('#codeBox').hidden = true; $('#browserBox').hidden = true; $('#btnLogin').hidden = false; $('#btnDevice').hidden = false; }
export function onAuthDone(p) {
  if (attempt === null || p.attempt !== attempt) return; // tentative périmée ou annulée
  attempt = null; stopLogin();
  if (!p.ok && p.mojangPending) { // Mojang n'a pas encore approuvé l'app : on continue via le Launcher officiel
    LS.set('opaline.official', '1'); state.skip = true; loginMsg(MOJANG_PENDING); toast(MOJANG_PENDING); refreshAuth(); return;
  }
  if (!p.ok) { loginMsg(p.error || 'La connexion a échoué.'); return; }
  refreshAuth(); toast('Connecté en tant que ' + (p.profile?.name || ''));
}

export function initAccount() {
  const start = async (mode) => {
    loginMsg('');
    try {
      // « Rester connecté » : appliqué avant la connexion, le jeton est mémorisé (ou non) à sa réussite
      state.settings = await api.settingsSet({ noRemember: !$('#keepLogin').checked }).catch(() => state.settings);
      const r = await api.authStart(mode); attempt = r.attempt;
      $('#btnLogin').hidden = true; $('#btnDevice').hidden = true;
      if (r.mode === 'browser') {
        $('#browserBox').hidden = false; $('#browserBox').dataset.uri = r.authorizeUrl; $('#cancelBrowser').focus(); return;
      }
      let left = r.expiresIn; $('#codeBox').hidden = false;
      $('#codeVal').textContent = r.userCode; $('#codeVal').setAttribute('aria-label', 'Code ' + [...r.userCode].join(', '));
      $('#codeUri').textContent = r.verificationUri.replace(/^https?:\/\/(www\.)?/, ''); $('#codeBox').dataset.uri = r.verificationUri; $('#codeBox').dataset.code = r.userCode;
      const tick = () => { $('#codeWait').textContent = `En attente de validation… le code expire dans ${Math.max(1, Math.ceil(left / 60))} min.`; left -= 15; };
      clearInterval(expTimer); tick(); expTimer = setInterval(tick, 15000); $('#copyCode').focus();
    } catch (e) { loginMsg(api.errMsg(e)); $('#btnLogin').hidden = false; $('#btnDevice').hidden = false; }
  };
  $('#btnLogin').addEventListener('click', () => start('browser'));
  const saveName = async (name) => { const r = await api.identitySet(name); state.auth = { ...state.auth, identity: r }; };
  $('#btnOfficial').addEventListener('click', async () => {
    const n = $('#mcName').value.trim();
    try { if (n) await saveName(n); } catch (e) { loginMsg(api.errMsg(e)); return; }
    LS.set('opaline.official', '1'); state.skip = true; await refreshAuth();
  });
  $('#accMcSave').addEventListener('click', async () => {
    try { await saveName($('#accMcName').value.trim()); toast('Pseudo enregistré'); } catch (e) { toast(api.errMsg(e)); return; }
    emit('auth'); renderAccount();
  });
  const device = async () => { if (attempt !== null) { attempt = null; try { await api.authCancel(); } catch { /* déjà terminé */ } stopLogin(); } start('device'); };
  $('#btnDevice').addEventListener('click', device); $('#btnDevice2').addEventListener('click', device);
  $('#reopenPage').addEventListener('click', async () => { try { await api.openUrl($('#browserBox').dataset.uri); } catch { toast('Impossible d’ouvrir le navigateur : copie l’adresse depuis Opaline ou utilise un code.'); } });
  $('#copyCode').addEventListener('click', () => copy($('#codeBox').dataset.code, 'Code copié'));
  $('#openUri').addEventListener('click', () => api.openUrl($('#codeBox').dataset.uri));
  for (const id of ['#cancelLogin', '#cancelBrowser']) $(id).addEventListener('click', async () => { attempt = null; try { await api.authCancel(); } catch { /* déjà terminé */ } stopLogin(); $('#btnLogin').focus(); });
  $('#btnLogout').addEventListener('click', async () => {
    state.skip = false; LS.set('opaline.official', '0');
    try { const r = await api.authSignOut(); if (r?.warning) toast(r.warning); else toast('Déconnecté'); } catch (e) { toast(api.errMsg(e)); }
    await refreshAuth();
  });

  $('#capes').addEventListener('change', async (e) => {
    const id = e.target.value || null;
    try { await api.capeSet(id); toast(id ? 'Cape appliquée' : 'Cape retirée'); } catch (er) { toast(api.errMsg(er)); }
    loadWardrobe();
  });
  $('#skinCards').addEventListener('click', async (e) => {
    const card = e.target.closest('[data-id]'), ab = e.target.closest('[data-a]'); if (!card || !ab) return;
    const k = skins.find((x) => x.id === card.dataset.id), a = ab.dataset.a;
    try {
      if (a === 'apply') { await api.skinApply(k.id); toast('Skin appliqué'); await loadWardrobe(); }
      else if (a === 'model') {
        if (ab.dataset.m === k.model) return;
        await api.skinSetModel(k.id, ab.dataset.m); toast(k.active ? 'Bras modifiés et appliqués au compte' : 'Bras modifiés'); await loadWardrobe();
      }
      else if (a === 'ren') { const i = $('.skn', card); i.focus(); i.select(); }
      else if (a === 'del') { confirmDel = k.id; renderSkins(); $('#skinCards [data-a=no]').focus(); }
      else if (a === 'no') { confirmDel = null; renderSkins(); }
      else if (a === 'yes') { await api.skinDelete(k.id); confirmDel = null; toast('Skin supprimé'); await loadWardrobe(); }
    } catch (er) { toast(api.errMsg(er)); }
  });
  $('#skinCards').addEventListener('change', async (e) => {
    const card = e.target.closest('[data-id]'); if (!card || !e.target.classList.contains('skn')) return;
    const k = skins.find((x) => x.id === card.dataset.id), name = e.target.value.trim() || k.name;
    try { await api.skinRename(k.id, name); toast('Skin renommé'); } catch (er) { toast(api.errMsg(er)); }
    loadWardrobe();
  });
  $('#model').addEventListener('click', (e) => { const b = e.target.closest('[data-m]'); if (!b) return; impModel = b.dataset.m; $$('#model button').forEach((x) => x.setAttribute('aria-checked', x === b)); if (pendingUrl) impPreview(pendingUrl); });
  $('#skinFile').addEventListener('change', (e) => skinFile(e.target.files[0]));
  const dz = $('#drop');
  ['dragenter', 'dragover'].forEach((n) => dz.addEventListener(n, (e) => { e.preventDefault(); dz.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((n) => dz.addEventListener(n, (e) => { e.preventDefault(); dz.classList.remove('over'); }));
  dz.addEventListener('drop', (e) => skinFile(e.dataTransfer.files[0]));
  // Application Tauri : la fenêtre intercepte le glisser-déposer et ne fournit que des chemins (HTML5 ne reçoit rien)
  const onAccount = () => $('#v-account').classList.contains('on') && !$('#wardrobe').hidden;
  api.listen('tauri://drag-enter', () => { if (onAccount()) dz.classList.add('over'); });
  api.listen('tauri://drag-leave', () => dz.classList.remove('over'));
  api.listen('tauri://drag-drop', async (d) => {
    dz.classList.remove('over');
    if (!onAccount() || !d?.paths?.length) return;
    const path = d.paths.find((p) => /\.png$/i.test(p));
    if (!path) { $('#dropMsg').textContent = 'Format refusé : PNG uniquement.'; return toast('Fichier refusé : PNG requis'); }
    try {
      const bin = Uint8Array.from(atob(await api.skinRead(path)), (c) => c.charCodeAt(0));
      skinFile(new File([bin], path.split(/[\\/]/).pop(), { type: 'image/png' }));
    } catch (er) { toast(api.errMsg(er)); }
  });
  $('#importSkin').addEventListener('click', async () => {
    if (!pending) return toast('Choisis d’abord un PNG 64×64 valide');
    try {
      await api.skinImport(pending.name.replace(/\.png$/i, '').slice(0, 24) || 'Skin importé', impModel, await b64(pending));
      pending = null; impPreview(null); $('#dropMsg').textContent = 'ou clique pour parcourir'; $('#skinFile').value = ''; toast('Skin importé dans la garde-robe'); loadWardrobe();
    } catch (er) { toast(api.errMsg(er)); }
  });
}
