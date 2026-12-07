// League pages: teams, team profiles, conferences, history, settings.

import { readAauLogos, applyAauLogos, DEFAULT_LOGOS } from './logo-import.js?v=20261206200202';
import { AAU_SCHOOLS, AAU_CONFERENCES, AAU_PROGRAMS } from './aau-schools.js?v=20261206200202';
import { realignmentFor, applyRealignment, skipRealignment, JOIN_RATING, onRealignmentLoaded } from './realign.js?v=20261206200202';
import { ctx, S, app, modal, $, $$, esc, toast, changed, persist, flushSave, cache, team, teamInfo, logoImg, teamOptions, teamHref, confLogo, confHref, confInfo, confColor, imageFileToDataUrl, readableOn, openGame, resultText, periodNote, gameDateOf, seasonLabel, seasonSpan } from './ui.js?v=20261206200202';
import { isFinal, winnerOf, resultFor, records, rpi, rating, indexName, usesNpi, confStandings, regSeasonChamp, regSeasonChamps, isIndependent } from './standings.js?v=20261206200202';
import { ovr } from './sim.js?v=20261206200202';
import { latestPoll, pollRankMap, pollSizeOf, POLL_SIZES, DEFAULT_POLL_SIZE } from './polls.js?v=20261206200202';
import { addTeam, removeTeam, renameTeam, addConference, renameConference, deleteConference, rebuildSchedule, startNextSeason, weekName, newLeague, beginOffseason, draftRemoveTeam, draftRestoreTeam, draftWarnings, coachName, coachSchool, hireCoach, newCoach, availableCoaches, backfillHitsErrors, placeRemaining, clearPoints, pointsLeft, migrateLeague, applyAlignment, canApplyAlignment, syncCoachBonus, devTotal, coachResumes, coachPrestige, prestigeLabel, coachBonus, programPrestiges, programLabel, fitLabel, defaultSettings, prestigeOf, syncRecruiting, coachShortlist, hireUnnamed } from './league.js?v=20261206200202';
import { starsLabel, describeUnit, POS, RATING_LABEL } from './recruiting.js?v=20261206200202';
import { hotSeat, HEAT } from './hotseat.js?v=20261206200202';
import { setRating } from './ratings.js?v=20261206200202';
import { confFormatName, aqConferences, aqMinOf, postseasonFinish, postseasonDetail, postseasonRecord, wsTeams, postWeeks, regWeeksOf, ncaaConfig, ncaaProblems, fieldSize, hasSupers, formatSummary, proposeField, DEFAULT_NCAA, mcwsVenue, allEvents, gameVenue } from './postseason.js?v=20261206200202';
import { DEFAULT_TOURNEY_WEEKS, DEFAULT_REG_WEEKS, DEFAULT_CONF_MATCHES, DEFAULT_MAX_MATCHES, confTarget, rivalriesOf } from './schedule.js?v=20261206200202';
import { exportLeague, clearLeague } from './store.js?v=20261206200202';
import { conferencesFor, sideOf } from './data.js?v=20261206200202';
import { clamp, fmtPct } from './util.js?v=20261206200202';
import { recordBook, teamPollHistory, headToHead } from './records.js?v=20261206200202';

const ui = { confFilter: '', ncaaDraft: null, teamSort: { k: 'ovr', dir: -1 }, coachSort: { k: 'now', dir: -1 }, teamTab: 'season', histTab: 'champions', recYear: null, h2hSort: { k: 'g', dir: -1 }, h2hFilter: 'all', memberSort: { k: 'titles', dir: -1 } };

// Click-to-sort table headers. `state` is { k, dir }; clicking the sorted
// column flips the direction, clicking another starts high-to-low (A-Z for text).
function sortTh(state, k, label, { num = true, text = false, title = '' } = {}) {
  const on = state.k === k;
  return `<th class="${num ? 'num ' : ''}sortable${on ? ' sorted' : ''}" data-sort="${k}" data-text="${text ? 1 : ''}" ${title ? `title="${esc(title)}"` : ''} aria-sort="${on ? (state.dir < 0 ? 'descending' : 'ascending') : 'none'}">${label}${on ? (state.dir < 0 ? ' ▾' : ' ▴') : ''}</th>`;
}
function bindSort(state, rerender) {
  $$('[data-sort]').forEach(th => (th.onclick = () => {
    const k = th.dataset.sort;
    if (state.k === k) state.dir *= -1; else { state.k = k; state.dir = th.dataset.text ? 1 : -1; }
    rerender();
  }));
}
function sortBy(list, state, val) {
  return [...list].sort((a, b) => {
    const x = val(a, state.k), y = val(b, state.k);
    const c = typeof x === 'string' || typeof y === 'string' ? String(x).localeCompare(String(y)) : (x ?? -Infinity) - (y ?? -Infinity);
    return c * state.dir;
  });
}
const rate = v => clamp(Math.round(Number(v) || 0), 40, 99);

function ratingBar(label, v, color, pre = null) {
  const pct = ((v - 40) / 59) * 100;
  const d = pre == null ? 0 : v - pre;
  return `<div class="rbar"><span class="rl">${label}</span><div class="rtrack"><div style="width:${pct}%;background:${esc(color)}"></div>${pre != null && d ? `<i class="rpre" style="left:${((pre - 40) / 59) * 100}%" title="Preseason ${pre}"></i>` : ''}</div><span class="rv">${v}</span><span class="rd ${d > 0 ? 'good' : d < 0 ? 'bad' : 'muted'}">${pre == null ? '' : d ? (d > 0 ? '+' : '') + d : '—'}</span></div>`;
}
const ovrOf = r => Math.round(r.off * 0.4 + r.pit * 0.3 + r.def * 0.3);
// Rating labels: stored as off / pit / def, shown as OFF / ST / DEF.
const RL = { off: 'OFF', pit: 'ST', def: 'DEF' };

// ---------- Coaches (shared pieces) ----------

// Dropdown for a team's head coach. Choosing a coach who leads another
// program hires him away and leaves that job open.
function coachSelect(teams, school, attr) {
  const L = ctx.league, cur = teams[school]?.coachId;
  const avail = availableCoaches(L, teams);
  const others = Object.values(teams).filter(t => t.school !== school && t.coachId).sort((a, b) => coachName(L, a.coachId).localeCompare(coachName(L, b.coachId)));
  return `<select class="coach-sel ${cur ? '' : 'vacant'}" ${attr}="${esc(school)}" aria-label="${esc(school)} head coach">
    ${cur ? `<option value="${cur}" selected>${esc(coachName(L, cur))}</option>` : ''}
    <option value="" ${cur ? '' : 'selected'}>— Vacant —</option>
    ${avail.length ? `<optgroup label="Available">${avail.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</optgroup>` : ''}
    ${others.length ? `<optgroup label="Hire from another program">${others.map(t => `<option value="${t.coachId}">${esc(coachName(L, t.coachId))} (${esc(t.school)})</option>`).join('')}</optgroup>` : ''}
    <option value="__new">+ New coach…</option></select>`;
}

function askCoachName(title, value = '') {
  return new Promise(resolve => {
    modal.innerHTML = `<div class="modal-head"><h2>${esc(title)}</h2><button class="btn ghost" data-x>✕</button></div>
      <div class="modal-body stack"><label class="field">Coach's name <input type="text" id="cn-name" value="${esc(value)}" autocomplete="off"></label></div>
      <div class="modal-foot"><span class="spacer"></span><button class="btn" data-x>Cancel</button><button class="btn primary" id="cn-save">Save</button></div>`;
    let result = null;
    $$('[data-x]', modal).forEach(b => (b.onclick = () => modal.close()));
    modal.onclose = () => resolve(result);
    const save = () => { const v = $('#cn-name', modal).value.trim(); if (!v) return toast("Type the coach's name.", true); result = v; modal.close(); };
    $('#cn-save', modal).onclick = save;
    $('#cn-name', modal).onkeydown = e => { if (e.key === 'Enter') save(); };
    modal.showModal();
    $('#cn-name', modal).focus();
  });
}

function bindCoachSelects(teams, attr) {
  $$(`[${attr}]`).forEach(sel => (sel.onchange = async () => {
    const school = sel.getAttribute(attr), L = ctx.league;
    let id = sel.value;
    if (id === '__new') {
      const name = await askCoachName(`New head coach for ${school}`);
      if (!name) return ctx.render();
      id = newCoach(L, name);
    }
    const from = hireCoach(teams, school, id || null);
    changed({ progress: false });
    toast(from ? `${coachName(L, id)} leaves ${from} for ${school}. ${from} needs a new coach.` : id ? `${coachName(L, id)} is ${school}'s head coach.` : `${school}'s head coach job is open.`);
  }));
}

// ---------- Teams ----------

export function renderTeams() {
  const s = S(), recs = cache.recs(), pr = cache.ranks();
  const confs = Object.keys(ctx.league.conferences).filter(c => !ctx.league.conferences[c].retired);
  const st = ui.teamSort;
  const pct = t => { const r = recs[t.school]; return r.w + r.l + (r.t || 0) ? (r.w + (r.t || 0) / 2) / (r.w + r.l + (r.t || 0)) : 0; };
  const val = (t, k) => ({ team: t.school, coach: coachName(ctx.league, t.coachId) || '~', conf: t.conference, off: t.off, pit: t.pit, def: t.def, ovr: t.off * 0.4 + t.pit * 0.3 + t.def * 0.3, rec: pct(t), poll: pr[t.school] ? -pr[t.school] : null })[k];
  const list = sortBy(Object.values(s.teams).filter(t => !ui.confFilter || t.conference === ui.confFilter), st, val);
  app.innerHTML = `
    <div class="section-head"><h1>${seasonLabel(s.year)} Teams</h1><span class="muted">${Object.keys(s.teams).length} teams</span><span class="spacer"></span><button class="btn primary" id="t-add">+ Add team</button></div>
    <div class="chips"><button class="chip ${!ui.confFilter ? 'active' : ''}" data-cf="">All</button>${confs.map(c => `<button class="chip ${ui.confFilter === c ? 'active' : ''}" data-cf="${esc(c)}">${esc(c)}</button>`).join('')}</div>
    <div class="card"><div class="table-wrap"><table class="teams-table">
      <thead><tr><th class="num">#</th>${sortTh(st, 'team', 'Team', { num: false, text: true })}${sortTh(st, 'coach', 'Head coach', { num: false, text: true })}${sortTh(st, 'conf', 'Conference', { num: false, text: true })}${sortTh(st, 'off', 'OFF', { title: 'Offense' })}${sortTh(st, 'pit', 'ST', { title: 'Special teams: kicking, punting and returns' })}${sortTh(st, 'def', 'DEF', { title: 'Defense' })}${sortTh(st, 'ovr', 'OVR')}${sortTh(st, 'rec', 'Record', { title: 'Sort by winning percentage' })}${sortTh(st, 'poll', 'Poll')}</tr></thead>
      <tbody>${list.map((t, i) => `<tr><td class="num muted">${i + 1}</td><td>${team(t.school, { rank: false })}</td>
        <td>${coachSelect(s.teams, t.school, 'data-coach')}</td>
        <td><select data-conf="${esc(t.school)}">${confs.map(c => `<option ${c === t.conference ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></td>
        ${['off', 'pit', 'def'].map(k => `<td class="num"><input type="number" min="40" max="99" class="rin" data-rate="${k}" data-team="${esc(t.school)}" value="${t[k]}"></td>`).join('')}
        <td class="num"><b data-ovr="${esc(t.school)}">${ovr(t)}</b>${t.base && ovr(t) !== ovrOf(t.base) ? ` <span class="rd ${ovr(t) > ovrOf(t.base) ? 'good' : 'bad'}" title="Since preseason">${ovr(t) > ovrOf(t.base) ? '▲' : '▼'}${Math.abs(ovr(t) - ovrOf(t.base))}</span>` : ''}</td><td class="num">${recs[t.school].w}-${recs[t.school].l}</td><td class="num muted">${pr[t.school] ?? ''}</td></tr>`).join('')}</tbody></table></div>
    <p class="small muted">Click a column header to sort (click again to flip it). Ratings run 40–99. OVR = 45% OFF (offense) + 10% ST (special teams: kicking, punting and returns) + 45% DEF (defense). Ratings also move during the season with results (▲▼ shows the change since preseason); Settings controls how much. Changes you make apply to games simulated from now on. Moving a team to another conference doesn't change games already scheduled; rebuild the schedule in Settings before the season starts, or edit games on the Schedule page.</p></div>`;
  $$('[data-cf]').forEach(b => (b.onclick = () => { ui.confFilter = b.dataset.cf; renderTeams(); }));
  bindSort(st, renderTeams);
  $$('[data-rate]').forEach(inp => (inp.onchange = () => {
    const t = s.teams[inp.dataset.team];
    setRating(t, inp.dataset.rate, rate(inp.value)); inp.value = t[inp.dataset.rate];
    $(`[data-ovr="${CSS.escape(t.school)}"]`).textContent = ovr(t);
    persist();
  }));
  $$('[data-conf]').forEach(sel => (sel.onchange = () => { s.teams[sel.dataset.conf].conference = sel.value; changed({ progress: false }); }));
  bindCoachSelects(s.teams, 'data-coach');
  $('#t-add').onclick = () => teamForm(s.teams, {
    note: !s.games.some(g => g.type === 'regular' && isFinal(g) && !g.filler) ? 'rebuild' : 'played',
    after: f => { if (f.rebuild) rebuildSchedule(s, ctx.league.seasons[s.year - 1] || null); },
  });
}

// Add-team form. `teams` is where the team goes: the current season's teams
// or next season's (offseason).
function teamForm(teams, { note = null, after = () => {}, conference = null } = {}) {
  const confs = Object.keys(ctx.league.conferences).filter(c => !ctx.league.conferences[c].retired);
  // AAU schools not in the dynasty yet: picking one fills in its details.
  const aauPick = Object.keys(AAU_SCHOOLS).filter(x => !teams[x]);
  modal.innerHTML = `<div class="modal-head"><h2>Add a team</h2><button class="btn ghost" data-x>✕</button></div>
    <div class="modal-body stack">
      ${aauPick.length ? `<div class="row"><label class="field" style="flex:1;min-width:200px">AAU school <select id="f-aau"><option value="">Pick an AAU school not in the dynasty yet…</option>${aauPick.map(x => `<option>${esc(x)}</option>`).join('')}</select></label></div>` : ''}
      <div class="row"><label class="field" style="flex:2;min-width:160px">School <input type="text" id="f-school" placeholder="e.g. Oregon State"></label>
        <label class="field" style="flex:1;min-width:110px">Mascot <input type="text" id="f-mascot" placeholder="Beavers"></label>
        <label class="field" style="width:90px">Abbr. <input type="text" id="f-abbr" maxlength="5" placeholder="ORST"></label></div>
      <div class="row"><label class="field" style="flex:2;min-width:160px">Home field <input type="text" id="f-stadium" placeholder="e.g. Homewood Field"></label>
        <label class="field" style="flex:1;min-width:140px">City <input type="text" id="f-city" placeholder="e.g. Corvallis, Ore."></label></div>
      <div class="row"><label class="field" style="flex:1;min-width:160px">Head coach <select id="f-coachsel"><option value="__new">New coach (type the name)</option>${availableCoaches(ctx.league, teams).map(c => `<option value="${c.id}">${esc(c.name)} (available)</option>`).join('')}</select></label>
        <label class="field" style="flex:1;min-width:160px" id="f-coachname-wrap">New coach's name <input type="text" id="f-coach" placeholder="Coach's name"></label></div>
      <div class="row">
        <label class="field" style="flex:1;min-width:160px">Conference <select id="f-conf">${confs.map(c => `<option ${c === conference ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label></div>
      <div class="row"><label class="field">Color <input type="color" id="f-color" value="#DC4405"></label><label class="field">Alt color <input type="color" id="f-alt" value="#000000"></label>
        ${['off', 'pit', 'def'].map(k => `<label class="field" style="width:80px">${RL[k]} <input type="number" min="40" max="99" id="f-${k}" value="65"></label>`).join('')}</div>
      ${note === 'rebuild' ? '<label class="check"><input type="checkbox" id="f-rebuild" checked> Rebuild this season\'s schedule to include the new team</label>'
        : note === 'played' ? '<p class="small muted">Games have been played this season, so the new team starts with an empty schedule. Add its games on the Schedule page, or add teams in the offseason so they get a full schedule.</p>' : ''}
    </div>
    <div class="modal-foot"><span class="spacer"></span><button class="btn" data-x>Cancel</button><button class="btn primary" id="f-save">Add team</button></div>`;
  $$('[data-x]', modal).forEach(b => (b.onclick = () => modal.close()));
  modal.onclose = () => ctx.render();
  $('#f-coachsel', modal).onchange = e => { $('#f-coachname-wrap', modal).style.display = e.target.value === '__new' ? '' : 'none'; };
  const aau = $('#f-aau', modal);
  if (aau) aau.onchange = () => {
    const x = AAU_SCHOOLS[aau.value];
    if (!x) return;
    const set = (id, v) => { const el = $(id, modal); if (el && v != null) el.value = v; };
    set('#f-school', aau.value); set('#f-mascot', x.mascot); set('#f-abbr', x.abbr); set('#f-city', x.city);
    set('#f-color', x.color.toLowerCase()); set('#f-alt', x.altColor.toLowerCase());
    if (confs.includes(x.conference)) set('#f-conf', x.conference);
    // Its home venue and head coach in this sport, when we have them (an
    // available coach of that name is picked, otherwise a new coach).
    const prog = AAU_PROGRAMS[ctx.league.side || Object.keys(AAU_PROGRAMS)[0]]?.[aau.value];
    if (prog) {
      set('#f-stadium', prog.stadium);
      const sel = $('#f-coachsel', modal), have = prog.coach && [...sel.options].find(o => o.value !== '__new' && o.textContent.replace(/ \(available\)$/, '') === prog.coach);
      if (prog.coach) { sel.value = have ? have.value : '__new'; if (!have) set('#f-coach', prog.coach); sel.onchange({ target: sel }); }
    }
  };
  $('#f-save', modal).onclick = () => {
    const v = id => $(id, modal).value.trim();
    try {
      const pick = v('#f-coachsel');
      const added = addTeam(ctx.league, teams, { school: v('#f-school'), mascot: v('#f-mascot'), stadium: v('#f-stadium'), city: v('#f-city'), coachId: pick === '__new' ? null : pick, coachName: pick === '__new' ? v('#f-coach') : '', abbr: v('#f-abbr').toUpperCase() || undefined, conference: v('#f-conf'), color: v('#f-color'), altColor: v('#f-alt'), off: rate(v('#f-off')), pit: rate(v('#f-pit')), def: rate(v('#f-def')) });
      if (!added.logoOverride && DEFAULT_LOGOS[added.school]) added.logoOverride = DEFAULT_LOGOS[added.school];
      after({ rebuild: !!$('#f-rebuild', modal)?.checked });
    } catch (e) { return toast(e.message, true); }
    modal.close(); changed({ progress: false }); toast('Team added.');
  };
  modal.showModal();
}

function conferenceForm(after = () => {}) {
  // AAU conferences not in this dynasty yet (or retired): picking one fills
  // in its name, abbreviation and color, and it gets its logo.
  const confPick = Object.keys(AAU_CONFERENCES).filter(c => !ctx.league.conferences[c] || ctx.league.conferences[c].retired);
  modal.innerHTML = `<div class="modal-head"><h2>Add a conference</h2><button class="btn ghost" data-x>✕</button></div>
    <div class="modal-body stack">${confPick.length ? `<div class="row"><label class="field" style="flex:1;min-width:200px">AAU conference <select id="cf-aau"><option value="">Pick an AAU conference not in the dynasty yet…</option>${confPick.map(c => `<option>${esc(c)}</option>`).join('')}</select></label></div>` : ''}<div class="row"><label class="field" style="flex:1;min-width:160px">Name <input type="text" id="cf-name" placeholder="e.g. West Coast"></label>
      <label class="field" style="width:90px">Abbr. <input type="text" id="cf-abbr" maxlength="5"></label><label class="field">Color <input type="color" id="cf-color" value="#2C5F8A"></label></div>
      <p class="small muted">Then move teams into it. Each conference gets an automatic bid to the AAU National Tournament.</p></div>
    <div class="modal-foot"><span class="spacer"></span><button class="btn" data-x>Cancel</button><button class="btn primary" id="cf-save">Add conference</button></div>`;
  $$('[data-x]', modal).forEach(b => (b.onclick = () => modal.close()));
  modal.onclose = () => ctx.render();
  const pickC = $('#cf-aau', modal);
  if (pickC) pickC.onchange = () => {
    const x = AAU_CONFERENCES[pickC.value];
    if (!x) return;
    $('#cf-name', modal).value = pickC.value; $('#cf-abbr', modal).value = x.abbr; $('#cf-color', modal).value = x.color.toLowerCase();
  };
  $('#cf-save', modal).onclick = () => {
    try {
      const name = $('#cf-name', modal).value.trim();
      addConference(ctx.league, name, { abbr: $('#cf-abbr', modal).value.trim().toUpperCase() || undefined, color: $('#cf-color', modal).value });
      const x = AAU_CONFERENCES[name], c = ctx.league.conferences[name];
      if (x && c && !c.logo) Object.assign(c, { logo: x.logo, altColor: c.altColor || x.altColor });
    }
    catch (e) { return toast(e.message, true); }
    after(); modal.close(); changed({ progress: false }); toast('Conference added.');
  };
  modal.showModal();
}

// ---------- Offseason ----------

// The hot-seat list for a finished season. Past results don't change in the
// offseason, so it's worked out once per season.
const hotSeatCache = new WeakMap();
function hotSeatFor(L) {
  const se = L.seasons[L.currentYear];
  if (!hotSeatCache.has(se)) hotSeatCache.set(se, hotSeat(L));
  return hotSeatCache.get(se);
}
const ordinalWord = n => ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Tenth'][n - 1] || `${n}th`;

onRealignmentLoaded(() => { if (ctx.league) ctx.render(); });

// A realignment saved on the AAU Dynasty's Realignment page: a card on the
// Offseason page, and a review where the commissioner picks what to apply.
function realignBanner() {
  const r = realignmentFor(ctx.league);
  if (!r) return '';
  const when = new Date(r.plan.saved).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const bits = [r.joins.length && `${r.joins.length} joining`, r.moves.length && `${r.moves.length} changing conferences`, r.leaves.length && `${r.leaves.length} leaving`, r.newConfs.length && `${r.newConfs.length} new conference${r.newConfs.length === 1 ? '' : 's'}`].filter(Boolean);
  return `<div class="card realign-card" style="margin-top:14px"><img src="img/aau-block.svg" alt="" class="rl-mark"><div class="rl-text"><b>Realignment from AAU Dynasty</b><span class="muted small">Saved ${esc(when)} · ${r.empty ? `nothing changes in this sport${r.notHere.length ? ` (${r.notHere.length} new school${r.notHere.length === 1 ? ' doesn\'t' : 's don\'t'} play it)` : ''}` : esc(bits.join(' · '))}</span></div>
    <span class="spacer"></span>${r.empty ? '<button class="btn" id="rl-skip">Dismiss</button>' : '<button class="btn ghost" id="rl-skip">Skip for this sport</button><button class="btn primary" id="rl-review">Review and apply</button>'}</div>`;
}
function bindRealign() {
  const r = realignmentFor(ctx.league);
  if (!r) return;
  const skip = $('#rl-skip'), review = $('#rl-review');
  if (skip) skip.onclick = () => { if (!r.empty && !confirm('Skip this realignment in this sport? Nothing changes here; the other sports still get it.')) return; skipRealignment(ctx.league, r); changed({ progress: false }); };
  if (review) review.onclick = () => realignModal(r);
}
function realignModal(r) {
  const L = ctx.league, conf = c => L.conferences[c] && !L.conferences[c].retired ? L.conferences[c] : { ...(AAU_CONFERENCES[c] || {}), ...(r.plan.conferences?.[c] || {}) };
  const cl = c => { const x = conf(c), here = L.conferences[c] && !L.conferences[c].retired; return `<span class="rl-conf">${here || !x.logo ? confLogo(c, 18) : `<span class="conf-logo" style="width:18px;height:18px"><img src="${esc(x.logo)}" alt="" onerror="this.parentNode.classList.add('broken')"><span class="conf-badge" style="width:18px;height:18px;font-size:8px;background:${esc(x.color || '#555')}">${esc(x.abbr || '')}</span></span>`}<span>${esc(c)}</span></span>`; };
  const look = s => { const x = AAU_SCHOOLS[s] || r.plan.info?.[s] || {}; return { school: s, abbr: x.abbr, color: x.color || '#666', altColor: x.altColor || '#fff', logoOverride: r.plan.info?.[s]?.logo || null }; };
  const box = (s, inner) => `<label class="rl-row"><input type="checkbox" data-rl="${esc(s)}" checked>${logoImg(L.draft.teams[s] || look(s), 22)}<b>${esc(s)}</b>${inner}</label>`;
  const group = (title, list, f, note = '') => list.length ? `<h3 class="rl-h">${title} <span class="muted">${list.length}</span></h3>${note ? `<p class="small muted" style="margin:0 0 6px">${note}</p>` : ''}${list.map(f).join('')}` : '';
  modal.innerHTML = `<div class="modal-head"><h2>Realignment for ${seasonLabel(L.draft.year)}</h2><button class="btn ghost" data-x>✕</button></div>
    <div class="modal-body rl-body">
      <p class="small muted" style="margin-top:0">From the Realignment page in AAU Dynasty. Untick anything you don't want in this sport.</p>
      ${r.newConfs.length ? `<h3 class="rl-h">New conferences</h3><div class="rl-confs">${r.newConfs.map(cl).join('')}</div>` : ''}
      ${group('Joining', r.joins, j => box(j.school, `<span class="muted small">${j.stadium ? esc(j.stadium) + ' · ' : ''}</span>${cl(j.to)}`), `New teams start at ${JOIN_RATING} in each rating${r.joins.some(j => !j.coach) ? ', with the head coach job open' : ''}; change them on this page.`)}
      ${group('Changing conferences', r.moves, m => box(m.school, `<span class="rl-move">${cl(m.from)}<span class="muted">→</span>${cl(m.to)}</span>`))}
      ${group('Leaving', r.leaves, l => box(l.school, `<span class="muted small">from the ${esc(l.from)}</span>`), 'Their history stays; you can bring them back on this page.')}
      ${r.notHere.length ? `<p class="small muted">Not in this sport: ${r.notHere.map(esc).join(', ')}.</p>` : ''}
      <label class="check" style="margin-top:10px"><input type="checkbox" id="rl-retire" checked> Retire conferences left with no teams</label>
    </div>
    <div class="modal-foot"><span class="spacer"></span><button class="btn" data-x>Cancel</button><button class="btn primary" id="rl-apply">Apply</button></div>`;
  $$('[data-x]', modal).forEach(b => (b.onclick = () => modal.close()));
  modal.onclose = () => ctx.render();
  $('#rl-apply', modal).onclick = () => {
    const pick = new Set($$('[data-rl]', modal).filter(x => x.checked).map(x => x.dataset.rl));
    try { applyRealignment(L, r, pick, { retireEmpty: $('#rl-retire', modal).checked }); } catch (e) { return toast(e.message, true); }
    modal.close(); changed({ progress: false }); toast(`Realignment applied: ${pick.size} change${pick.size === 1 ? '' : 's'}.`);
  };
  modal.showModal();
}

export function renderOffseason() {
  const L = ctx.league, cur = L.seasons[L.currentYear];
  if (cur.phase !== 'complete') {
    app.innerHTML = `<div class="section-head"><h1>Offseason</h1></div><div class="empty">The offseason opens once the ${seasonLabel(cur.year)} national champion is crowned. Then you can add teams and conferences and realign before the ${seasonLabel(cur.year + 1)} season.</div>`;
    return;
  }
  const d = beginOffseason(L);
  d.moves ||= [];
  persist();
  const prev = cur.teams, prevRecs = records(cur);
  const confs = Object.keys(L.conferences).filter(c => !L.conferences[c].retired);
  const teams = Object.values(d.teams);
  const warnings = draftWarnings(L);
  const moved = t => prev[t.school] && prev[t.school].conference !== t.conference;
  const careers = coachCareers();
  syncCoachBonus(L);
  const plan = syncRecruiting(L);
  const resumes = coachResumes(L);
  const prestigeBadge = id => { const p = prestigeOf(L, resumes, id); return `<span class="prestige p-${prestigeLabel(p).toLowerCase()}" title="Coach prestige ${p} (50 is average), from their career record, National Tournament and semifinal trips and titles">${prestigeLabel(p)} · ${p}</span>`; };
  const rec = t => prevRecs[t] ? `${prevRecs[t].w}-${prevRecs[t].l}` : '';
  // A rating with − and + buttons and its change since last season.
  const ratingCell = (t, k) => {
    const from = t.dev?.start?.[k] ?? prev[t.school]?.[k];
    const x = from != null ? t[k] - from : 0;
    return `<td class="num"><span class="rstep"><button class="btn sm" data-step="-1" data-k="${k}" data-team="${esc(t.school)}" aria-label="Lower ${k.toUpperCase()}">−</button><input type="number" min="40" max="99" class="rin" data-drate="${k}" data-team="${esc(t.school)}" value="${t[k]}" aria-label="${esc(t.school)} ${k.toUpperCase()}"><button class="btn sm" data-step="1" data-k="${k}" data-team="${esc(t.school)}" aria-label="Raise ${k.toUpperCase()}">+</button></span><span class="delta ${x > 0 ? 'good' : x < 0 ? 'bad' : ''}" data-delta="${k}">${x ? (x > 0 ? '+' : '') + x : ''}</span></td>`;
  };
  const pointsCell = t => {
    if (!t.dev) return '<td class="num muted small">New</td>';
    const left = pointsLeft(t), p = devTotal(t), cb = t.dev.cb || 0;
    const pb = t.dev.pb || 0, sg = x => `${x > 0 ? '+' : ''}${x}`;
    const why = `Development: results and luck ${sg(t.dev.pts)}; coach ${sg(cb)}${t.coachId ? (t.dev.coachNew ? ` (new hire, ${fitLabel(t.dev.fit).toLowerCase()})` : '') : ' (no head coach)'}. Recruiting is applied to the ratings already.`;
    // For negative points, "left" counts down toward zero as ratings are lowered.
    const label = left === 0 ? 'all placed' : Math.sign(left) === Math.sign(p) && p !== 0 ? `${Math.abs(left)} ${p < 0 ? 'to take off' : 'to place'}` : `${Math.abs(left)} over`;
    return `<td class="num pts-cell"><b class="pts-big ${p > 0 ? 'good' : p < 0 ? 'bad' : ''}" title="${esc(why)}">${p > 0 ? '+' : ''}${p}</b>
      <div class="small muted pts-why">${sg(t.dev.pts)} results${pb ? ` · <span class="${pb > 0 ? 'good' : 'bad'}">${sg(pb)} program</span>` : ''}${cb ? ` · <span class="${cb > 0 ? 'good' : 'bad'}">${sg(cb)} coach</span>` : ''}</div>
      <div class="small ${left ? 'warn-text' : 'muted'}">${label}</div>${recLine(t)}
      <div class="pts-btns">${left ? `<button class="btn sm" data-auto="${esc(t.school)}" title="Place the remaining points at random">Auto</button>` : ''}${left !== p ? `<button class="btn sm ghost" data-clear="${esc(t.school)}" title="Undo this team's placements">Reset</button>` : ''}</div></td>`;
  };
  // What recruiting, graduation and the portal did to a team (already in its ratings).
  const recLine = t => {
    const r = t.dev?.recruit;
    if (!r) return '';
    const sg = x => `${x > 0 ? '+' : ''}${x}`, dl = ['off', 'pit', 'def'].filter(k => r.delta[k]).map(k => `${sg(r.delta[k])} ${RATING_LABEL[k]}`).join(', ') || 'no change';
    const tip = `Recruiting, graduation and the transfer portal, already in the ratings: ${dl}. ${r.cls ? `Signed the #${r.cls.rank} class (${r.cls.stars} stars). ` : ''}${r.lost ? `Lost ${r.lost} to the portal. ` : ''}${r.gained ? `Added ${r.gained} transfer${r.gained > 1 ? 's' : ''}.` : ''}`;
    return `<div class="small rec-line" title="${esc(tip)}"><span class="stars">${r.cls ? starsLabel(r.cls.stars) : ''}</span> <span class="${r.total > 0 ? 'good' : r.total < 0 ? 'bad' : 'muted'}">${sg(r.total)} roster</span>${r.gained ? ` <span class="good">+${r.gained}T</span>` : ''}${r.lost ? ` <span class="bad">−${r.lost}T</span>` : ''}</div>`;
  };
  const coachCell = t => {
    const id = t.coachId;
    return `<td><div class="coach-cell">${id ? `<a class="team-link" href="${coachHref(id)}">${esc(coachName(L, id))}</a>${prestigeBadge(id)}${t.dev?.coachNew ? `<span class="badge fit fit-${t.dev.fit >= 1.4 ? 'great' : t.dev.fit >= 0.8 ? 'good' : t.dev.fit >= 0.3 ? 'slow' : 'rough'}" title="Hired this offseason. A new coach's prestige counts double, and how their first year goes is a roll: this one is a ${fitLabel(t.dev.fit).toLowerCase()}.">New · ${fitLabel(t.dev.fit)}</span>` : ''}` : '<span class="badge manual">Vacant</span>'}
      <button class="btn sm" data-hire="${esc(t.school)}">${id ? 'Change' : 'Hire'}</button>${id ? `<button class="btn sm ghost" data-fire="${esc(t.school)}" title="Fire ${esc(coachName(L, id))}" aria-label="Fire coach">✕</button>` : ''}</div></td>`;
  };
  const card = c => {
    const list = teams.filter(t => t.conference === c).sort((a, b) => a.school.localeCompare(b.school));
    return `<div class="card off-conf"><div class="row" style="margin-bottom:8px">${confLogo(c, 28)}<h2 style="margin:0">${esc(c)}</h2><span class="muted small">${list.length} team${list.length === 1 ? '' : 's'}</span><span class="spacer"></span><button class="btn sm" data-addto="${esc(c)}">+ Team</button></div>
      ${list.length ? `<div class="table-wrap"><table class="off-table"><thead><tr><th>Team</th><th>Head coach</th><th class="num" title="Development points to place: last season's results and luck, and the head coach. Recruiting is already in the ratings (shown under the points).">Points</th><th class="num">OFF</th><th class="num">ST</th><th class="num">DEF</th><th class="num">OVR</th><th>Conference</th><th></th></tr></thead><tbody>
        ${list.map(t => `<tr data-row="${esc(t.school)}"><td><span class="team">${logoImg(t, 18)}${prev[t.school] ? `<a class="team-link" href="${teamHref(t.school)}">${esc(t.school)}</a>` : esc(t.school)}</span>${!prev[t.school] ? ' <span class="badge real">New</span>' : moved(t) ? ` <span class="badge manual" title="From ${esc(prev[t.school].conference)}">Moved</span>` : ''}${prev[t.school] ? `<div class="small muted">${rec(t.school)} in ${seasonLabel(cur.year)}${t.dev ? ` · <span class="prog-tag" title="Program prestige ${t.dev.prestige} (50 is average): recent winning, National Tournament bids, semifinal trips, titles and final poll ranks, newer seasons counting most">${programLabel(t.dev.prestige)} ${t.dev.prestige}</span>` : ''}</div>` : ''}</td>
          ${coachCell(t)}${pointsCell(t)}
          ${['off', 'pit', 'def'].map(k => ratingCell(t, k)).join('')}
          <td class="num ovr-cell"><b>${ovr(t)}</b></td>
          <td><select data-dconf="${esc(t.school)}" aria-label="Move ${esc(t.school)}">${confs.map(x => `<option ${x === c ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></td>
          <td><button class="btn sm danger" data-drm="${esc(t.school)}" title="Leave the dynasty">✕</button></td></tr>`).join('')}</tbody></table></div>`
        : '<p class="muted small">No teams yet. Move teams in with the Conference menus, or add a new one.</p>'}
      ${!list.length && !isIndependent(c) ? `<button class="btn sm danger" data-delconf="${esc(c)}">Delete conference</button>` : ''}</div>`;
  };
  // ---- coaching carousel ----
  const open = teams.filter(t => !t.coachId).sort((a, b) => a.school.localeCompare(b.school));
  const avail = availableCoaches(L, d.teams).map(c => ({ ...c, ...careers[c.id] })).sort((a, b) => b.w - a.w || a.name.localeCompare(b.name));
  const cline = c => `${c.w}-${c.l}${c.titles ? ` · ${c.titles} title${c.titles > 1 ? 's' : ''}` : ''}${c.mcws ? ` · ${c.mcws} semifinals` : ''}`;
  const moveLine = m => {
    const who = `<a class="team-link" href="${coachHref(m.coach)}">${esc(coachName(L, m.coach))}</a>`;
    if (m.type === 'fire') return `<span class="mv-tag fire">Out</span><span>${who} out at <b>${esc(m.school)}</b></span>`;
    if (m.from) return `<span class="mv-tag poach">Poached</span><span>${who} leaves ${esc(m.from)} for <b>${esc(m.school)}</b></span>`;
    return `<span class="mv-tag hire">Hired</span><span>${who} takes over at <b>${esc(m.school)}</b></span>`;
  };
  // ---- hot seat: suggested firings (the commissioner decides) ----
  const T0 = d.teams;
  d.kept ||= {};
  const hs = hotSeatFor(L);
  const hsRow = x => {
    const t = T0[x.school], gone = !t ? 'Left the dynasty' : t.coachId !== x.coachId ? (t.coachId ? 'Replaced' : 'Fired') : null;
    const kept = !gone && d.kept[x.school];
    return `<div class="hs-row hs-${x.level}${gone || kept ? ' hs-done' : ''}">
      <span class="team">${logoImg(t || prev[x.school], 22)}<span><b>${esc(x.school)}</b><div class="small"><a class="team-link" href="${coachHref(x.coachId)}">${esc(coachName(L, x.coachId))}</a> <span class="muted">· ${ordinalWord(x.seasons)} season · ${x.w}-${x.l} there</span></div></span></span>
      <span class="hs-why small">${x.reasons.map(esc).join(' · ') || '<span class="muted">Below expectations</span>'}${x.cool.length ? `<div class="muted">In their favor: ${x.cool.map(esc).join(' · ')}</div>` : ''}</span>
      <span class="hs-act"><span class="badge heat-${x.level}" title="Heat score ${x.score}">${HEAT[x.level].label}</span>
        ${gone ? `<span class="badge">${gone}</span>` : kept ? `<span class="badge">Kept</span><button class="btn sm ghost" data-unkeep="${esc(x.school)}">Undo</button>` : `<button class="btn sm danger" data-fire="${esc(x.school)}">Fire</button><button class="btn sm" data-keep="${esc(x.school)}">Keep</button>`}</span></div>`;
  };
  const hsMain = hs.filter(x => x.level !== 'warm'), hsWarm = hs.filter(x => x.level === 'warm');
  const hotSeatCard = `<div class="card hotseat"><div class="row" style="margin-bottom:6px"><h2 style="margin:0">Hot seat</h2><span class="muted small">${hs.filter(x => x.level === 'fire').length} firing${hs.filter(x => x.level === 'fire').length === 1 ? '' : 's'} suggested · ${hs.filter(x => x.level === 'hot').length} on the hot seat · ${hsWarm.length} warm</span></div>
    <p class="small muted" style="margin:0 0 10px">Suggestions only, based on each coach's results at the school against what the roster should have done, recent trend, losing streaks, missed National Tournament tournaments and conference finish. Titles, deep runs and a new coach's first seasons count in their favor. Nothing changes unless you fire someone.</p>
    ${hsMain.length ? hsMain.map(hsRow).join('') : '<p class="muted small">No coach is on the hot seat this offseason.</p>'}
    ${hsWarm.length ? `<details class="hs-warm"><summary class="small">Warm seats (${hsWarm.length})</summary>${hsWarm.map(hsRow).join('')}</details>` : ''}</div>`;
  const carousel = `${hotSeatCard}<div class="card carousel" style="margin-top:14px">
    <div class="row" style="margin-bottom:10px"><h2 style="margin:0">Coaching carousel</h2><span class="muted small">${open.length} open job${open.length === 1 ? '' : 's'} · ${avail.length} available coach${avail.length === 1 ? '' : 'es'} · ${d.moves.length} move${d.moves.length === 1 ? '' : 's'}</span><span class="spacer"></span><button class="btn sm" id="o-newcoach">+ New coach</button></div>
    <div class="carousel-grid">
      <section><h3>Open jobs</h3>${open.length ? open.map(t => `<div class="job"><span class="team">${logoImg(t, 22)}<b>${esc(t.school)}</b></span><span class="muted small">${esc(t.conference)}${prev[t.school] ? ` · ${rec(t.school)}` : ''}</span><button class="btn sm primary" data-hire="${esc(t.school)}">Find a coach</button><div class="small muted job-short">Shortlist: ${coachShortlist(L, t.school).slice(0, 3).map(c => esc(c.label)).join(' · ')}</div></div>`).join('') : '<p class="muted small">Every program has a head coach. Use ✕ next to a coach to open a job, or "Change" to hire someone away.</p>'}</section>
      <section><h3>Available</h3>${avail.length ? avail.slice(0, 12).map(c => `<div class="cand-mini"><a class="team-link" href="${coachHref(c.id)}"><b>${esc(c.name)}</b></a><span class="muted small">${c.seasons?.length ? cline(c) : 'No seasons yet'}</span></div>`).join('') + (avail.length > 12 ? `<p class="muted small">+${avail.length - 12} more on the Coaches page.</p>` : '') : '<p class="muted small">No coaches without a job.</p>'}</section>
      <section><h3>Moves this offseason</h3>${d.moves.length ? `<ol class="moves">${[...d.moves].reverse().map(m => `<li>${moveLine(m)}</li>`).join('')}</ol>` : '<p class="muted small">No changes yet.</p>'}</section>
    </div></div>`;
  // ---- recruiting and the portal ----
  const recruitCard = plan ? (() => {
    const cls = Object.entries(plan.classes).filter(([sc]) => T0[sc]).sort((a, b) => a[1].rank - b[1].rank);
    const starSel = (sc, c) => `<select data-stars="${esc(sc)}" aria-label="${esc(sc)} class stars"><option value="">Auto (${c.override ? '—' : c.stars}★)</option>${[5, 4, 3, 2, 1].map(n => `<option value="${n}" ${d.recruit.stars[sc] === n ? 'selected' : ''}>${starsLabel(n)}</option>`).join('')}</select>`;
    const clsRow = ([sc, c]) => `<tr><td class="num">${c.rank}</td><td><span class="team">${logoImg(T0[sc], 18)}${esc(sc)}</span></td><td class="stars">${starsLabel(c.stars)}${c.override ? ' <span class="badge manual">Set</span>' : ''}</td><td class="num">${c.value}</td><td>${starSel(sc, c)}</td></tr>`;
    const names = Object.keys(T0).sort();
    const ents = plan.entries.filter(e => T0[e.from]);
    const destSel = e => `<select data-portal="${esc(e.id)}" aria-label="Destination"><option value="__auto" ${d.recruit.portal[e.id] === undefined ? 'selected' : ''}>Auto${d.recruit.portal[e.id] === undefined && e.to ? ` (${esc(e.to)})` : ''}</option><option value="" ${d.recruit.portal[e.id] === '' ? 'selected' : ''}>Stays at ${esc(e.from)}</option>${names.filter(x => x !== e.from).map(x => `<option ${d.recruit.portal[e.id] === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>`;
    const entRow = e => `<tr><td class="stars">${starsLabel(e.stars)}</td><td>${POS[e.pos]} <span class="muted small">(${RATING_LABEL[e.pos]} ${e.share}, through ${e.until})</span></td><td><span class="team">${logoImg(T0[e.from], 18)}${esc(e.from)}</span><div class="small muted">${esc(e.reason)}</div></td><td>${e.to ? `<span class="team">${logoImg(T0[e.to], 18)}<b>${esc(e.to)}</b></span>` : '<span class="muted">Stays</span>'}</td><td>${destSel(e)}</td></tr>`;
    return `<div class="card recruit" style="margin-top:14px"><div class="row" style="margin-bottom:6px"><h2 style="margin:0">Recruiting</h2><span class="muted small">${cls.length} classes · ${ents.filter(e => e.to).length} transfer${ents.filter(e => e.to).length === 1 ? '' : 's'}</span><span class="spacer"></span>${Object.keys(d.recruit.stars).length || Object.keys(d.recruit.portal).length ? '<button class="btn sm ghost" id="o-recreset">Undo overrides</button>' : ''}</div>
      <p class="small muted" style="margin:0 0 10px">Every school signs a class. Program prestige, the head coach, last season's record and a little luck decide how good it is. A class helps a bit as freshmen and fully by its third year, then graduates after four. Players also leave through the portal, more often after a coaching change, a losing season or from a loaded roster, and land at a program near their level with playing time, a coach they like and a reasonable trip home. All of this is already in each team's ratings; the points to place are development. Set a class's stars or send a transfer elsewhere to override.</p>
      <div class="recruit-grid"><section><h3>Class rankings</h3><div class="table-wrap"><table class="rec-table"><thead><tr><th class="num">#</th><th>School</th><th>Class</th><th class="num" title="Rating points the class adds over its four years">Value</th><th>Override</th></tr></thead><tbody>${cls.slice(0, 25).map(clsRow).join('')}</tbody></table></div>${cls.length > 25 ? `<details><summary class="small">All ${cls.length} classes</summary><div class="table-wrap"><table class="rec-table"><tbody>${cls.slice(25).map(clsRow).join('')}</tbody></table></div></details>` : ''}</section>
      <section><h3>Transfer portal</h3>${ents.length ? `<div class="table-wrap"><table class="rec-table"><thead><tr><th>Rating</th><th>Player</th><th>Leaving</th><th>Going to</th><th>Override</th></tr></thead><tbody>${ents.map(entRow).join('')}</tbody></table></div>` : '<p class="muted small">Nobody entered the portal.</p>'}</section></div></div>`;
  })() : '';
  const removed = Object.keys(d.removed || {});
  let unplaced = teams.filter(t => t.dev && pointsLeft(t) !== 0).length;
  const ptsStatus = n => n ? `${n} team${n === 1 ? ' has' : 's have'} points to place or ${n === 1 ? 'is' : 'are'} over budget` : 'Every team\'s points are placed';
  app.innerHTML = `
    <div class="section-head"><h1>${seasonLabel(d.year)} Offseason</h1><span class="muted">${teams.length} teams in ${new Set(teams.map(t => t.conference)).size} conferences</span><span class="spacer"></span>
      <button class="btn" id="o-conf">+ Add conference</button><button class="btn" id="o-team">+ Add team</button><button class="btn primary" id="o-start">Start the ${seasonLabel(d.year)} season</button></div>
    <div class="hint">Set up the ${seasonLabel(d.year)} season. Every team has already signed a <b>recruiting class</b>, lost its seniors and seen players come and go in the <b>transfer portal</b> (see Recruiting below); that's in its ratings now. On top of that, each team earned <b>development points</b> from last season (a winning record, beating expectations and a deep postseason run earn more; plus the head coach and some luck). The <b>Points</b> column shows what each team has to place: use − and + on OFF, ST and DEF to put them where they make sense (a team with negative points takes them off). <b>Auto</b> places a team's remaining points at random, and <b>Reset</b> undoes its placements. Move teams with the <b>Conference</b> menus, add teams or conferences, and run the coaching carousel. Nothing is scheduled until you start the season.</div>
    ${warnings.length ? `<div class="hint warn" style="margin-top:10px">${warnings.map(esc).join('<br>')}</div>` : ''}
    ${removed.length ? `<div class="card" style="margin-top:14px"><b>Leaving the dynasty:</b> ${removed.map(t => `<span class="chip-static">${esc(t)} <button class="btn sm" data-restore="${esc(t)}">Bring back</button></span>`).join(' ')}</div>` : ''}
    ${realignBanner()}
    <div style="margin-top:14px">${carousel}</div>${recruitCard}
    <div class="row" style="margin:16px 0 0"><h2 style="margin:0">Teams</h2><span class="muted small" id="o-ptsstatus">${ptsStatus(unplaced)}</span><span class="spacer"></span><button class="btn sm" id="o-autoall" ${unplaced ? '' : 'disabled'}>Auto-place all remaining</button><button class="btn sm ghost" id="o-clearall">Reset all</button></div>
    <div class="off-grid" style="margin-top:10px">${confs.filter(c => !isIndependent(c) || teams.some(t => t.conference === c)).map(card).join('')}</div>`;
  const T = d.teams;
  const setRate = (t, k, v) => { t[k] = rate(v); t.base = { ...(t.base || {}), [k]: t[k] }; };
  // Rating changes update their own row in place, so the page doesn't jump.
  const refreshRow = school => {
    const t = T[school], tr = app.querySelector(`tr[data-row="${CSS.escape(school)}"]`);
    if (!tr) return;
    for (const k of ['off', 'pit', 'def']) {
      const inp = tr.querySelector(`[data-drate="${k}"]`);
      if (inp && document.activeElement !== inp) inp.value = t[k];
      const from = t.dev?.start?.[k] ?? prev[school]?.[k], x = from != null ? t[k] - from : 0;
      const sp = tr.querySelector(`[data-delta="${k}"]`);
      if (sp) { sp.textContent = x ? (x > 0 ? '+' : '') + x : ''; sp.className = `delta ${x > 0 ? 'good' : x < 0 ? 'bad' : ''}`; }
    }
    const pc = tr.querySelector('.pts-cell');
    if (pc) pc.outerHTML = pointsCell(t);
    tr.querySelector('.ovr-cell').innerHTML = `<b>${ovr(t)}</b>`;
    unplaced = Object.values(T).filter(x => x.dev && pointsLeft(x) !== 0).length;
    $('#o-ptsstatus').textContent = ptsStatus(unplaced);
    $('#o-autoall').disabled = !unplaced;
    persist();
  };
  const grid = $('.off-grid');
  grid.addEventListener('click', e => {
    const b = e.target.closest('[data-step], [data-auto], [data-clear]');
    if (!b) return;
    if (b.dataset.step) { const t = T[b.dataset.team], k = b.dataset.k; setRate(t, k, t[k] + Number(b.dataset.step)); refreshRow(t.school); }
    else if (b.dataset.auto) { placeRemaining(T[b.dataset.auto], Math.random); refreshRow(b.dataset.auto); }
    else if (b.dataset.clear) { clearPoints(T[b.dataset.clear]); refreshRow(b.dataset.clear); }
  });
  grid.addEventListener('change', e => {
    const inp = e.target.closest('[data-drate]');
    if (!inp) return;
    setRate(T[inp.dataset.team], inp.dataset.drate, inp.value); inp.value = T[inp.dataset.team][inp.dataset.drate]; refreshRow(inp.dataset.team);
  });
  $('#o-autoall').onclick = () => { if (!confirm(`Place the remaining points at random for ${unplaced} team${unplaced === 1 ? '' : 's'}? Points you've already placed stay put.`)) return; for (const t of Object.values(T)) if (t.dev) placeRemaining(t, Math.random); changed({ progress: false }); };
  $('#o-clearall').onclick = () => { if (!confirm('Undo every team\'s point placements? Ratings go back to last season\'s.')) return; for (const t of Object.values(T)) clearPoints(t); changed({ progress: false }); };
  $$('[data-hire]').forEach(b => (b.onclick = () => hireModal(d, b.dataset.hire)));
  $$('[data-fire]').forEach(b => (b.onclick = () => {
    const t = T[b.dataset.fire], id = t.coachId;
    if (!confirm(`Fire ${coachName(L, id)} at ${t.school}? He stays in the dynasty as an available coach.`)) return;
    t.coachId = null; d.moves.push({ type: 'fire', coach: id, school: t.school });
    changed({ progress: false }); toast(`${t.school}'s head coach job is open.`);
  }));
  $$('[data-stars]').forEach(sel => (sel.onchange = () => { if (sel.value) d.recruit.stars[sel.dataset.stars] = Number(sel.value); else delete d.recruit.stars[sel.dataset.stars]; changed({ progress: false }); }));
  $$('[data-portal]').forEach(sel => (sel.onchange = () => { if (sel.value === '__auto') delete d.recruit.portal[sel.dataset.portal]; else d.recruit.portal[sel.dataset.portal] = sel.value; changed({ progress: false }); }));
  const rr = $('#o-recreset'); if (rr) rr.onclick = () => { d.recruit = { stars: {}, portal: {} }; changed({ progress: false }); };
  $$('[data-keep]').forEach(b => (b.onclick = () => { d.kept[b.dataset.keep] = true; changed({ progress: false }); toast(`${b.dataset.keep} keeps its coach.`); }));
  $$('[data-unkeep]').forEach(b => (b.onclick = () => { delete d.kept[b.dataset.unkeep]; changed({ progress: false }); }));
  $('#o-newcoach').onclick = async () => { const n = await askCoachName('Add a coach'); if (n) { newCoach(L, n); changed({ progress: false }); toast(`${n} added as an available coach.`); } else ctx.render(); };
  $$('[data-dconf]').forEach(sel => (sel.onchange = () => { T[sel.dataset.dconf].conference = sel.value; changed({ progress: false }); toast(`${sel.dataset.dconf} moves to the ${sel.value}.`); }));
  $$('[data-drm]').forEach(b => (b.onclick = () => { if (confirm(`Remove ${b.dataset.drm} from the dynasty starting in ${seasonLabel(d.year)}? Its history stays.`)) { draftRemoveTeam(L, b.dataset.drm); changed({ progress: false }); } }));
  $$('[data-restore]').forEach(b => (b.onclick = () => { draftRestoreTeam(L, b.dataset.restore); changed({ progress: false }); }));
  $$('[data-addto]').forEach(b => (b.onclick = () => teamForm(T, { conference: b.dataset.addto })));
  $$('[data-delconf]').forEach(b => (b.onclick = () => { try { deleteConference(L, { teams: T }, b.dataset.delconf); changed({ progress: false }); } catch (e) { toast(e.message, true); } }));
  $('#o-team').onclick = () => teamForm(T);
  bindRealign();
  $('#o-conf').onclick = () => conferenceForm();
  $('#o-start').onclick = () => {
    const extra = unplaced ? ` ${unplaced} team${unplaced === 1 ? ' still has' : 's still have'} rating points not placed. Unplaced points are lost; ratings stay as they are now.` : '';
    if (!confirm(`Start the ${seasonLabel(d.year)} season with ${Object.keys(T).length} teams? The schedule is built from this alignment.${extra}`)) return;
    try { const ns = startNextSeason(L); L.viewYear = ns.year; } catch (e) { return toast(e.message, true); }
    location.hash = '#/home'; changed({ progress: false }); toast(`Welcome to ${seasonLabel(d.year)}.`);
  };
}

// Hiring for one program: every candidate (available coaches first, then
// coaches at other programs, who would leave for this job) with their résumé.
function hireModal(d, school) {
  const L = ctx.league, T = d.teams, careers = coachCareers(), resumes = coachResumes(L);
  const current = T[school].coachId;
  const devOn = S().settings?.development !== 'none' && T[school].dev;
  const cands = Object.values(L.coaches || {}).filter(c => c.id !== current).map(c => {
    const k = careers[c.id] || { w: 0, l: 0, seasons: [], titles: 0, mcws: 0, ncaa: 0 };
    const pr = prestigeOf(L, resumes, c.id);
    // What hiring him would do to this team's points (a returning coach counts as staying).
    const isNew = c.id !== T[school].dev?.coach0, amp = 0.8 + (T[school].dev?.prestige ?? 50) / 250;
    const bonus = isNew ? Math.round(coachBonus(pr, true) * amp) : coachBonus(pr, false);
    return { ...c, ...k, pr, bonus, at: coachSchool(T, c.id), pct: k.w + k.l + (k.t || 0) ? (k.w + (k.t || 0) / 2) / (k.w + k.l + (k.t || 0)) : 0 };
  }).sort((a, b) => (a.at ? 1 : 0) - (b.at ? 1 : 0) || b.pr - a.pr || b.titles - a.titles || b.pct - a.pct || a.name.localeCompare(b.name));
  // The search committee's shortlist: named coaches and unnamed candidates
  // (named when hired).
  const amp = 0.8 + (T[school].dev?.prestige ?? 50) / 250;
  const short = coachShortlist(L, school).filter(c => c.id !== current);
  const srow = (c, i) => { const bonus = Math.round(coachBonus(c.prestige, true) * amp);
    return `<div class="cand"><div class="cand-main"><b>${esc(c.label)}</b>${c.kind === 'unnamed' ? ' <span class="badge">Unnamed</span>' : ''}<div class="small muted">${esc(c.note)}</div></div>
    <div class="cand-stats"><span title="${c.kind === 'unnamed' ? 'Starting prestige from their pedigree; their record takes over once they coach' : 'Coach prestige (50 is average)'}"><b>${c.prestige}</b><span class="muted small">${prestigeLabel(c.prestige)}</span></span>${devOn ? `<span title="Rating points they'd likely add this offseason (a new hire's first year is a roll)"><b class="${bonus > 0 ? 'good' : bonus < 0 ? 'bad' : ''}">${bonus > 0 ? '+' : ''}${bonus}</b><span class="muted small">Expected</span></span>` : ''}</div>
    <button class="btn sm ${c.kind === 'head' ? '' : 'primary'}" data-short="${i}">${c.kind === 'head' ? 'Hire away' : 'Hire'}</button></div>`; };
  const row = c => `<div class="cand"><div class="cand-main"><b>${esc(c.name)}</b>
      <div class="small muted">${c.at ? `Head coach at ${esc(c.at)}` : 'Available'}${c.seasons.length ? ` · ${c.seasons.length} season${c.seasons.length > 1 ? 's' : ''}` : ' · No seasons yet'}</div></div>
    <div class="cand-stats"><span><b>${c.w}-${c.l}</b><span class="muted small">${c.w + c.l + (c.t || 0) ? fmtPctLocal(c.pct) : ''}</span></span><span title="AAU National Tournaments"><b>${c.ncaa}</b><span class="muted small">Nat. Tourn.</span></span><span title="semifinal trips"><b>${c.mcws}</b><span class="muted small">semifinal</span></span><span title="National titles"><b>${c.titles}</b><span class="muted small">Titles</span></span><span title="Coach prestige (50 is average)"><b>${c.pr}</b><span class="muted small">${prestigeLabel(c.pr)}</span></span>${devOn ? `<span title="Rating points they'd likely add to ${esc(school)} this offseason. A new hire's first year is a roll: it can go better or worse than this."><b class="${c.bonus > 0 ? 'good' : c.bonus < 0 ? 'bad' : ''}">${c.bonus > 0 ? '+' : ''}${c.bonus}</b><span class="muted small">${c.id !== T[school].dev?.coach0 ? 'Expected' : 'Points'}</span></span>` : ''}</div>
    <button class="btn sm ${c.at ? '' : 'primary'}" data-pick="${c.id}">${c.at ? 'Hire away' : 'Hire'}</button></div>`;
  modal.innerHTML = `<div class="modal-head"><h2>${esc(school)} head coach</h2><button class="btn ghost" data-x>✕</button></div>
    <div class="modal-body"><p class="small muted" style="margin-top:0">${current ? `Replacing ${esc(coachName(L, current))}, who becomes available.` : 'This job is open.'} Hiring a coach from another program opens that job.${devOn ? ` A coach's <b>prestige</b> (career record, National Tournament and semifinal trips, titles; 50 is average) adds rating points this offseason, and a new hire's prestige counts double, so a big name can turn a program around faster. It isn't guaranteed: each new hire's first year is a roll, and some flop. ${esc(school)}'s program prestige is ${T[school].dev?.prestige ?? '—'}${T[school].dev ? ` (${programLabel(T[school].dev.prestige)})` : ''}; bigger programs magnify a hire either way.` : ''}</p>
      <h3 style="margin:4px 0 6px">Shortlist</h3><div class="cand-list short-list">${short.map(srow).join('')}</div>
      <details style="margin-top:10px"><summary class="small">Every coach in the dynasty (${cands.length})</summary><div class="cand-list">${cands.map(row).join('') || '<p class="muted">No other coaches in the dynasty yet.</p>'}</div></details></div>
    <div class="modal-foot"><button class="btn" id="hm-new">+ New coach</button><span class="spacer"></span><button class="btn" data-x>Cancel</button></div>`;
  $$('[data-x]', modal).forEach(b => (b.onclick = () => modal.close()));
  modal.onclose = () => ctx.render();
  const hire = id => {
    const was = T[school].coachId;
    const from = hireCoach(T, school, id);
    if (was && was !== id) d.moves.push({ type: 'fire', coach: was, school });
    d.moves.push({ type: 'hire', coach: id, school, from });
    modal.close(); changed({ progress: false });
    toast(from ? `${coachName(L, id)} leaves ${from} for ${school}. ${from} needs a new coach.` : `${coachName(L, id)} is ${school}'s head coach.`);
  };
  $$('[data-pick]', modal).forEach(b => (b.onclick = () => hire(b.dataset.pick)));
  $$('[data-short]', modal).forEach(b => (b.onclick = async () => {
    const c = short[Number(b.dataset.short)];
    if (c.kind !== 'unnamed') return hire(c.id);
    modal.onclose = null; modal.close(); await new Promise(r => setTimeout(r, 0));
    const n = await askCoachName(`Name the new ${school} head coach (${c.label})`);
    if (!n) return ctx.render();
    const was = T[school].coachId, id = hireUnnamed(L, school, c, n);
    if (was) d.moves.push({ type: 'fire', coach: was, school });
    d.moves.push({ type: 'hire', coach: id, school });
    changed({ progress: false }); toast(`${n} (${c.label}) is ${school}'s head coach.`);
  }));
  $('#hm-new', modal).onclick = async () => { modal.onclose = null; modal.close(); await new Promise(r => setTimeout(r, 0)); const n = await askCoachName(`New head coach for ${school}`); if (n) hire(newCoach(L, n)); else ctx.render(); };
  modal.showModal();
}

// ---------- Team profile ----------

// Line chart of a team's poll rank by week (1 at the top; unranked weeks
// sit on the "NR" line and break the line).
function pollChart(pts, color) {
  const W = 760, H = 210, L = 36, R = 12, T = 12, B = 30;
  const n = pts.length, step = n > 1 ? (W - L - R) / (n - 1) : 0;
  const x = i => L + (n > 1 ? i * step : (W - L - R) / 2);
  const SIZE = Math.max(pollSizeOf(S()), ...pts.map(p => p.rank || 0));
  const y = rk => T + ((rk ?? SIZE + 3) - 1) / (SIZE + 2) * (H - T - B);
  const grid = [1, 5, 10, 15, 20, 25].filter(v => v <= SIZE).map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="pc-grid"/><text x="${L - 8}" y="${y(v) + 4}" class="pc-yl">${v}</text>`).join('')
    + `<line x1="${L}" x2="${W - R}" y1="${y(null)}" y2="${y(null)}" class="pc-grid pc-nr"/><text x="${L - 8}" y="${y(null) + 4}" class="pc-yl">NR</text>`;
  let path = '', open = false;
  pts.forEach((p, i) => { if (p.rank) { path += `${open ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.rank).toFixed(1)}`; open = true; } else open = false; });
  const dots = pts.map((p, i) => `<g><title>${esc(p.title)}: ${p.rank ? '#' + p.rank : 'unranked'}</title><circle cx="${x(i)}" cy="${y(p.rank)}" r="${p.rank ? 4.5 : 3}" class="${p.rank ? 'pc-dot' : 'pc-nrdot'}" style="${p.rank ? `fill:${esc(color)}` : ''}"/>${p.rank && (n <= 12 || i % 2 === 0 || i === n - 1) ? `<text x="${x(i)}" y="${y(p.rank) - 9}" class="pc-val">${p.rank}</text>` : ''}</g>`).join('');
  const xl = pts.map((p, i) => `<text x="${x(i)}" y="${H - 10}" class="pc-xl">${esc(p.label)}</text>`).join('');
  return `<div class="pc-wrap"><svg class="pollchart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Poll rank by week">${grid}<path d="${path}" class="pc-line" style="stroke:${esc(color)}"/>${dots}${xl}</svg></div>
    <p class="small muted">P = preseason, CT = after conference tournaments, F = final poll.</p>`;
}

// Postseason cell for team and coach histories: where the season ended
// (linked to that bracket), then the NCAA and conference tournament records.
export const postseasonHref = (year, d) => `#/postseason/${year}/${d.tab}${d.ev ? `/${d.ev}` : ''}`;
function finishCell(year, h) {
  const d = h.detail, pr = h.pr || {};
  const top = d ? `<a href="${postseasonHref(year, d)}">${esc(d.text)}</a>` : h.finish ? esc(h.finish) : '';
  const bits = [];
  if (pr.ncaa && (pr.ncaa.w + pr.ncaa.l + (pr.ncaa.t || 0))) bits.push(`National Tournament ${pr.ncaa.w}-${pr.ncaa.l}`);
  if (pr.conf && (pr.conf.w + pr.conf.l + (pr.conf.t || 0))) {
    const c = pr.conf, href = postseasonHref(year, { tab: 'conf', ev: c.ev });
    bits.push(`<a class="muted" href="${href}">Conf. tournament ${c.w}-${c.l}${c.champ ? ', champion' : c.out ? `, out in ${esc(c.out)}` : ''}</a>`);
  }
  if (!top && !bits.length) return '<span class="muted">—</span>';
  return `${top || '<span class="muted">No National Tournament bid</span>'}${bits.length ? `<div class="small muted">${bits.join(' · ')}</div>` : ''}`;
}

function seasonSummary(season, name) {
  const recs = records(season), reg = records(season, g => g.type === 'regular');
  if (!recs[name]) return null;
  const st = confStandings(season, season.teams[name].conference, reg);
  const pos = st.findIndex(x => x.team === name) + 1;
  const fp = season.polls?.final ? pollRankMap(season.polls.final)[name] : null;
  return { rec: recs[name], pos, confSize: st.length, tChamp: season.post?.confT?.[season.teams[name].conference]?.champion === name, ...(() => { const cs = regSeasonChamps(season, season.teams[name].conference, reg, rating(season, g => g.type === 'regular')); return { regChamp: cs.includes(name), regShared: cs.includes(name) && cs.length > 1 }; })(), finish: postseasonFinish(season, name), detail: postseasonDetail(season, name), pr: postseasonRecord(season, name), finalRank: fp };
}

// Program history: all-time totals, poll history by season, dynasty record.
function teamHistoryTab(name, t, history) {
  const L = ctx.league;
  const prog = recordBook(L).programs.find(p => p.team === name) || { seasons: 0, w: 0, l: 0, reg: 0, conf: 0, ncaa: 0, mcws: 0, titles: 0 };
  const ph = teamPollHistory(L, name);
  const sum = k => ph.reduce((a, x) => a + x[k], 0);
  const finals = ph.filter(x => x.done);
  const best = Math.min(...ph.map(x => x.high).filter(Boolean));
  const color = t.color === '#000000' || t.color === '#FFFFFF' ? t.altColor : t.color;
  const kpi = (v, l) => `<div class="kpi"><div class="v">${v}</div><div class="l">${l}</div></div>`;
  const nr = v => v ?? '<span class="muted">NR</span>';
  const chartPts = finals.map(x => ({ label: seasonLabel(x.year).slice(2), title: `${seasonLabel(x.year)} final poll`, rank: x.final }));
  return `
    <div class="card"><h2>All-time</h2><div class="kpis kpis-sm">
      ${kpi(prog.seasons, 'Seasons')}${kpi(`${prog.w}-${prog.l}`, 'Record')}${kpi(fmtPct(prog.w / ((prog.w + prog.l + (prog.t || 0)) || 1)), 'Win pct')}
      ${kpi(prog.reg, 'Reg. season titles')}${kpi(prog.conf, 'Tournament titles')}${kpi(prog.ncaa, 'National Tournaments')}${kpi(prog.mcws, 'Semifinals')}${kpi(prog.titles, 'National titles')}
      ${(() => { const pp = programPrestiges(L, { [name]: t })[name]; return `<div class="kpi" title="Program prestige (50 is average): recent winning, National Tournament bids, semifinal trips, titles and final poll ranks, newer seasons counting most. It adds or takes away offseason rating points.">${'<div class="v">'}${pp}</div><div class="l">Prestige · ${programLabel(pp)}</div></div>`; })()}
    </div></div>
    <div class="card" style="margin-top:16px"><h2>Dynasty record</h2><div class="table-wrap"><table><thead><tr><th>Season</th><th>Conference</th><th>Coach</th><th class="num">Record</th><th class="num">Conf</th><th>Conference finish</th><th>Postseason</th><th class="num">Final rank</th></tr></thead><tbody>       ${history.map(([y, h]) => `<tr><td>${seasonLabel(y)}</td><td>${(() => { const c = ctx.league.seasons[y].teams[name].conference; return `<a class="conf-cell" href="${confHref(c)}">${confLogo(c, 18)}<span>${esc(c)}</span></a>`; })()}</td><td>${coachLink(ctx.league.seasons[y].teams[name].coachId) || '—'}</td><td class="num">${h.rec.w}-${h.rec.l}</td><td class="num">${h.rec.cw}-${h.rec.cl}</td><td>${h.pos ? `${h.pos} of ${h.confSize}` : ''}${h.regChamp ? ` <span class="badge">Reg. season ${h.regShared ? 'co-champ' : 'champ'}</span>` : ''}${h.tChamp ? ' <span class="badge gold">Tournament champ</span>' : ''}</td><td>${finishCell(y, h)}</td><td class="num">${h.finalRank ?? '<span class="muted">NR</span>'}</td></tr>`).join('')}</tbody></table></div></div>
    ${(() => {
      const rows = history.map(([y]) => [y, ctx.league.seasons[y]?.recruiting]).filter(([, rc]) => rc?.classes?.[name]);
      if (!rows.length) return '';
      const list = l => l.join('<br>') || '<span class="muted">—</span>';
      return `<div class="card" style="margin-top:16px"><h2>Recruiting</h2><div class="table-wrap"><table><thead><tr><th>Season</th><th>Class</th><th class="num">Rank</th><th class="num" title="Rating points the class adds over its four years">Value</th><th>Transfers in</th><th>Transfers out</th></tr></thead><tbody>${rows.map(([y, rc]) => {
        const c = rc.classes[name], n = Object.keys(rc.classes).length, p = rc.portal || [];
        return `<tr><td>${seasonLabel(y)}</td><td class="stars">${starsLabel(c.stars)}</td><td class="num">${c.rank} <span class="muted small">of ${n}</span></td><td class="num">${c.value ?? ''}</td><td class="small">${list(p.filter(e => e.to === name).map(e => `${starsLabel(e.stars)} ${POS[e.pos]} from ${esc(e.from)}`))}</td><td class="small">${list(p.filter(e => e.from === name).map(e => `${starsLabel(e.stars)} ${POS[e.pos]} to ${esc(e.to || '—')}`))}</td></tr>`;
      }).join('')}</tbody></table></div><p class="small muted">The class each season and its portal moves, saved when the season started (History → Recruiting has every school's).</p></div>`;
    })()}
    <div class="card" style="margin-top:16px"><h2>Ranking history</h2>
      <div class="kpis kpis-sm">
        ${kpi(`${sum('ranked')}<span class="kpi-sep">/</span>${sum('polls')}`, 'Polls ranked')}${kpi(sum('at1'), 'Polls at #1')}${kpi(Number.isFinite(best) ? '#' + best : '—', 'Highest rank')}
        ${kpi(finals.filter(x => x.final && x.final <= 10).length, 'Final top-10s')}${kpi(finals.filter(x => x.final).length, 'Final ranked')}${kpi(sum('fp'), 'First-place votes')}
      </div>
      ${chartPts.length > 1 ? `<h3 style="margin-top:14px">Final poll by season</h3>${pollChart(chartPts, color).replace(/<p class="small muted">[^<]*<\/p>/, '')}` : ''}
      <div class="table-wrap"><table><thead><tr><th>Season</th><th class="num">Preseason</th><th class="num">Highest</th><th class="num">Lowest</th><th class="num">Final</th><th class="num">Polls ranked</th><th class="num">At #1</th><th class="num" title="First-place votes across the season">1st-place votes</th></tr></thead><tbody>
        ${[...ph].reverse().map(x => `<tr><td>${seasonLabel(x.year)}${x.done ? '' : '<span class="muted">*</span>'}</td><td class="num">${nr(x.pre)}</td><td class="num">${nr(x.high)}</td><td class="num">${nr(x.low)}</td><td class="num">${x.done ? `<b>${nr(x.final)}</b>` : '<span class="muted">—</span>'}</td><td class="num">${x.ranked} of ${x.polls}</td><td class="num">${x.at1 || ''}</td><td class="num">${x.fp || ''}</td></tr>`).join('') || '<tr><td colspan="8" class="muted">No polls yet.</td></tr>'}
      </tbody></table></div>
      <p class="small muted">"Lowest" is the lowest rank while ranked. * season in progress.</p></div>`;
}

// All-time head-to-head against every opponent.
function teamH2HTab(name) {
  const f = ui.h2hFilter;
  let rows = headToHead(ctx.league, name);
  if (f === 'conf') rows = rows.filter(r => r.cw + r.cl + r.ct).map(r => ({ ...r, w: r.cw, l: r.cl, t: r.ct, g: r.cw + r.cl + r.ct, pct: (r.cw + r.ct / 2) / (r.cw + r.cl + r.ct) }));
  if (f === 'post') rows = rows.filter(r => r.pw + r.pl + r.pt).map(r => ({ ...r, w: r.pw, l: r.pl, t: r.pt, g: r.pw + r.pl + r.pt, pct: (r.pw + r.pt / 2) / (r.pw + r.pl + r.pt) }));
  const st = ui.h2hSort;
  const val = (r, k) => k === 'opp' ? r.opp : k === 'last' ? r.last.year * 1000 + r.last.week : k === 'streak' ? r.streakN : k === 'conf' ? (teamInfo(r.opp)?.conference || '') : r[k];
  rows = st.k === 'g' ? [...rows].sort((a, b) => st.dir * (a.g - b.g) || b.w - a.w || a.opp.localeCompare(b.opp)) : sortBy(rows, st, val);
  const tot = rows.reduce((a, r) => ({ w: a.w + r.w, l: a.l + r.l, t: a.t + (r.t || 0) }), { w: 0, l: 0, t: 0 });
  const winning = rows.filter(r => r.w > r.l).length, losing = rows.filter(r => r.w < r.l).length;
  const last = r => { const x = r.last; return `<span class="small"><b class="${x.res === 'W' ? 'good' : x.res === 'L' ? 'bad' : ''}">${x.res}</b> ${x.us}-${x.them} · ${seasonLabel(x.year)} ${x.type === 'regular' ? `Wk ${x.week}` : esc((x.label || '').split(' · ')[0])}${x.oppRank ? ` <span class="muted">vs #${x.oppRank}</span>` : ''}</span>`; };
  return `<div class="card">
    <div class="row" style="margin-bottom:10px"><h2 style="margin:0">Head-to-head</h2><span class="spacer"></span>
      <div class="seg">${[['all', 'All games'], ['conf', 'Conference'], ['post', 'Postseason']].map(([k, l]) => `<button class="btn sm ${f === k ? 'primary' : ''}" data-h2hf="${k}">${l}</button>`).join('')}</div></div>
    <div class="kpis kpis-sm">
      <div class="kpi"><div class="v">${rows.length}</div><div class="l">Opponents</div></div>
      <div class="kpi"><div class="v">${tot.w}-${tot.l}</div><div class="l">Record</div></div>
      <div class="kpi"><div class="v">${winning}</div><div class="l">Winning records vs</div></div>
      <div class="kpi"><div class="v">${losing}</div><div class="l">Losing records vs</div></div>
    </div>
    <div class="table-wrap"><table class="h2h-table"><thead><tr>${sortTh(st, 'opp', 'Opponent', { num: false, text: true })}${sortTh(st, 'conf', 'Conference', { num: false, text: true })}${sortTh(st, 'g', 'M', { title: 'Games' })}${sortTh(st, 'w', 'W')}${sortTh(st, 'l', 'L')}${sortTh(st, 'pct', 'Pct')}${f === 'all' ? sortTh(st, 'diff', 'Goal diff', { title: 'Goals scored minus goals allowed, all meetings' }) : ''}${sortTh(st, 'streak', 'Streak')}${sortTh(st, 'first', 'First met')}${sortTh(st, 'last', 'Last meeting', { num: false })}</tr></thead>
    <tbody>${rows.map(r => `<tr class="${r.w > r.l ? 'h2h-up' : r.w < r.l ? 'h2h-down' : ''}"><td>${team(r.opp, { rank: false, size: 18 })}</td><td class="small muted">${esc(teamInfo(r.opp)?.conference || '')}</td><td class="num">${r.g}</td><td class="num">${r.w}</td><td class="num">${r.l}</td><td class="num"><b>${fmtPct(r.pct)}</b></td>${f === 'all' ? `<td class="num ${r.diff > 0 ? 'good' : r.diff < 0 ? 'bad' : ''}">${r.diff > 0 ? '+' : ''}${r.diff}</td>` : ''}<td class="num">${r.streak}</td><td class="num">${r.first}</td><td>${last(r)}</td></tr>`).join('') || `<tr><td colspan="10" class="muted">No ${f === 'post' ? 'postseason ' : f === 'conf' ? 'conference ' : ''}games yet.</td></tr>`}</tbody></table></div>
    <p class="small muted">Every meeting in the dynasty, postseason included under All games. Streak and last meeting count all games. Ranks are from the poll in effect at the time.</p></div>`;
}

// ---------- team schedule (rows like a college athletics site) ----------
const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// A calendar date for a game ("Nov 9"): week 1 starts the first Monday in
// November (schedule.js), postseason Mondays fall in the next week.
export function gameDate(s, g) {
  const date = gameDateOf(s, g);
  return `${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}`;
}

function teamScheduleRows(s, name, t, games) {
  if (!games.length) return '<p class="muted">No games.</p>';
  const evName = Object.fromEntries(allEvents(s).map(ev => [ev.id, ev]));
  // One box for the regular season in date order (conference games carry
  // the conference's logo) and one per tournament, preseason ones included
  // (the owner's call, Nov. 2026). Each box's record is in its header.
  const group = g => {
    if (g.tourney) return { key: g.tourney, title: g.label };
    if (g.type === 'conf') { const ev = evName[g.event]; return { key: g.event, title: `${ev?.conf || ''} Tournament` }; }
    if (g.type === 'regional' || g.type === 'super') { const ev = evName[g.event]; return { key: g.event, title: ev?.name || 'AAU National Tournament' }; }
    if (g.type === 'mcws') return { key: 'mcws', title: s.settings.mcwsName || 'Semifinals' };
    if (g.type === 'regular') return { key: 'reg', title: 'Regular season' };
    return null;
  };
  const conf = s.teams[name]?.conference || t.conference;
  const tally = {};
  for (const g of games) {
    const grp = group(g); if (!grp || !isFinal(g)) continue;
    const k = (tally[grp.key] ||= { W: 0, L: 0, T: 0, cW: 0, cL: 0, cT: 0, c: 0 }), res = resultFor(g, name);
    if (res === 'W' || res === 'L' || res === 'T') { k[res]++; if (g.confGame) { k['c' + res]++; k.c++; } }
  }
  const groups = [];
  for (const g of games) { const grp = group(g) || { key: 'other', title: 'Other' }; const last = groups[groups.length - 1]; if (last && last.key === grp.key) last.games.push(g); else groups.push({ ...grp, games: [g] }); }
  const DOWN = { Mon: 'Mon', Tue: 'Tue', Wed: 'Wed', Thu: 'Thu', Fri: 'Fri', Sat: 'Sat', Sun: 'Sun' };
  const row = g => {
    const home = g.home === name, opp = home ? g.away : g.home;
    const fin = isFinal(g), res = fin ? resultFor(g, name) : null;
    const v = gameVenue(s, g), site = v.host;
    const where = site === name ? 'Home' : site === opp ? 'Away' : 'Neutral';
    const extra = fin ? (g.pk ? `SO ${Math.max(g.pk.home, g.pk.away)}-${Math.min(g.pk.home, g.pk.away)}` : periodNote(g)) : '';
    const ranks = fin ? cache.ranksAt(g.week) : cache.ranks();
    const oppRank = ranks[opp];
    const seedNote = g.type === 'regular' ? '' : (() => { const lbl = (g.label || '').split(' · ').slice(-1)[0]; return lbl ? ` · ${esc(lbl)}` : ''; })();
    const tag = g.confGame ? `<span class="ts2-conf" title="${esc(conf)} game">${confLogo(conf, 22)}</span>` : '';
    const result = fin
      ? `<a class="ts2-res" href="#" data-box="${g.id}" title="Box score"><span class="ts2-wl ${res === 'W' ? 'w' : res === 'L' ? 'l' : 't'}">${res}</span><b>${home ? g.homeR : g.awayR}–${home ? g.awayR : g.homeR}</b>${extra ? `<small>${extra}</small>` : ''}</a>`
      : `<span class="muted">${esc(DOWN[g.day] || g.day)}</span>`;
    return `<div class="ts2-row" data-g="${g.id}" tabindex="0" role="button" aria-label="${esc(`${gameDate(s, g)}: ${where === 'Away' ? 'at' : 'vs.'} ${opp}${fin ? `, ${res === 'W' ? 'won' : res === 'L' ? 'lost' : 'tied'}` : ''}`)}">
      <span class="ts2-date">${esc(DOWN[g.day] || g.day)}, ${gameDate(s, g)}</span>
      <span class="ts2-where">${where}</span>
      <span class="ts2-opp"><span class="ts2-mine"${ranks[name] ? ` title="${esc(name)}'s rank that week"` : ''}>${ranks[name] ? `#${ranks[name]}` : ''}</span><span class="ts2-vs">${where === 'Away' ? 'at' : 'vs'}</span><span class="ts2-logo">${logoImg(teamInfo(opp), 30)}</span>${oppRank ? `<span class="ts2-rank">${oppRank}</span>` : ''}<a class="team-link" href="${teamHref(opp)}">${esc(opp)}</a>${seedNote ? `<span class="muted small">${seedNote}</span>` : ''}${tag}</span>
      <span class="ts2-venue">${v.stadium ? `<b>${esc(v.stadium)}</b>` : ''}${v.city ? `<span>${esc(v.city)}</span>` : ''}</span>
      <span class="ts2-result">${result}</span>
    </div>`;
  };
  const head = gr => { const k = tally[gr.key]; const rec = k ? `${k.W}-${k.L}${k.T ? `-${k.T}` : ''}${gr.key === 'reg' && k.c ? ` · ${esc(confInfo(conf).abbr || conf)} ${k.cW}-${k.cL}${k.cT ? `-${k.cT}` : ''}` : ''}` : ''; return `<div class="ts2-head"><span>${esc(gr.title)}</span>${rec ? `<span class="ts2-hrec">${rec}</span>` : ''}</div>`; };
  return `${groups.map(gr => `<section class="ts2-box">${head(gr)}<div class="ts2-scroll"><div class="ts2-cols"><span>Date</span><span>Where</span><span>Opponent</span><span>Venue</span><span>Result</span></div>${gr.games.map(row).join('')}</div></section>`).join('')}
    <p class="small muted" style="margin-top:10px">Click a game or its result for the box score. Ranks are from the poll in effect when the game was played.</p>`;
}

// The team's header (the AAU look, Nov. 2026): its colors edge to edge, the
// logo on a white tile, conference and city, the name, coach and field, this
// season's title banners, and a strip of the season's numbers.
const heroColor = t => (/^#[0-9a-f]{6}$/i.test(t.color || '') && !['#ffffff', '#000000'].includes(t.color.toLowerCase()) ? t.color : t.altColor || '#0b1f3a');
function teamHero(s, name, t, rec, pr, r) {
  const bg = /^#[0-9a-f]{6}$/i.test(t.color || '') && t.color.toLowerCase() !== '#ffffff' ? t.color : (t.altColor || '#0b1f3a');
  const ink = readableOn(bg), acc = readableOn(bg, t.altColor);
  const conf = t.conference, indep = isIndependent(conf);
  const banners = [];
  const d = postseasonDetail(s, name);
  if (d && s.post?.mcws?.champion === name) banners.push(`<a class="th-banner gold" href="${postseasonHref(s.year, d)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4h10v4a5 5 0 0 1-10 0z"/><path d="M7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4M12 13v4M8 21h8M9 17h6"/></svg><b>${s.year}</b><span>National champions</span></a>`);
  else if (d) banners.push(`<a class="th-banner" href="${postseasonHref(s.year, d)}"><b>${s.year}</b><span>${esc(d.text)}</span></a>`);
  if (!indep && s.teams[name]) {
    const regRecs = records(s, g => g.type === 'regular');
    if (s.phase !== 'regular' && regSeasonChamps(s, conf, regRecs, r).includes(name)) banners.push(`<a class="th-banner" href="${confHref(conf)}">${confLogo(conf, 26)}<b>${s.year}</b><span>${esc(confInfo(conf).abbr || conf)} champions</span></a>`);
    if (s.post?.confT?.[conf]?.champion === name) banners.push(`<a class="th-banner" href="${confHref(conf)}">${confLogo(conf, 26)}<b>${s.year}</b><span>${esc(confInfo(conf).abbr || conf)} tournament</span></a>`);
  }
  let place = '';
  if (!indep && s.teams[name]) { const st = confStandings(s, conf, records(s, g => g.type === 'regular'), r); const i = st.findIndex(x => x.team === name); if (i >= 0) place = ` · ${i + 1}${['st', 'nd', 'rd'][i] || 'th'}`; }
  const finalPoll = !!s.polls?.final;
  const stat = (v, l) => `<div class="th-stat"><b>${v}</b><span>${l}</span></div>`;
  return `<section class="team-hero2" style="--tb:${esc(bg)};--ti:${ink};--ta:${acc}">
    <div class="th-top">
      <div class="th-logo">${logoImg(t, 96)}</div>
      <div class="th-main">
        <span class="th-kick">${indep ? 'Independent' : `<a href="${confHref(conf)}">${esc(conf)}</a>`}${t.city ? ` · ${esc(t.city)}` : ''}</span>
        <h1 class="th-name">${pr[name] ? `<span class="th-rank">${pr[name]}</span>` : ''}${esc(name)}${t.mascot ? ` <span class="th-mascot">${esc(t.mascot)}</span>` : ''}</h1>
        <span class="th-sub">${t.coachId ? `Head coach ${coachLink(t.coachId, 'color:inherit')}` : 'Head coach job open'}${t.stadium ? ` · ${esc(t.stadium)}` : ''}</span>
      </div>
      ${banners.length ? `<div class="th-banners">${banners.join('')}</div>` : ''}
    </div>
    ${s.teams[name] ? `<div class="th-strip">
      ${stat(`${rec.w}-${rec.l}${rec.t ? `-${rec.t}` : ''}`, 'Overall')}
      ${indep ? '' : stat(`${rec.cw}-${rec.cl}${rec.ct ? `-${rec.ct}` : ''}`, `${esc(confInfo(conf).abbr || 'Conf')}${place}`)}
      ${stat(pr[name] ? `No. ${pr[name]}` : 'NR', finalPoll ? `Final Top ${pollSizeOf(s)}` : `Top ${pollSizeOf(s)}`)}
      ${stat(r[name]?.rank ?? '—', `${indexName(s)} rank`)}
      ${stat(`${rec.rs}–${rec.ra}`, 'Points for–against')}
      ${stat(`${t.off} · ${t.pit} · ${t.def}`, `${RL.off} · ${RL.pit} · ${RL.def}`)}
      ${stat(rec.streak || '—', 'Streak')}
    </div>` : ''}
  </section>`;
}

export function renderTeamPage(name) {
  const s = S(), t = s.teams[name] || teamInfo(name);
  if (!t) { app.innerHTML = `<div class="empty">No team called ${esc(name)}. <a href="#/teams">All teams</a></div>`; return; }
  const inSeason = !!s.teams[name];
  const recs = cache.recs(), r = rating(s), pr = cache.ranks();
  const rec = recs[name] || { w: 0, l: 0, cw: 0, cl: 0, rs: 0, ra: 0, streak: '', hw: 0, hl: 0, aw: 0, al: 0 };
  const games = s.games.filter(g => g.home === name || g.away === name).sort((a, b) => a.week - b.week || a.order - b.order || a.id - b.id);
  const pollPts = Object.entries(s.polls || {}).sort((a, b) => (a[0] === 'final' ? 99 : +a[0]) - (b[0] === 'final' ? 99 : +b[0]))
    .map(([w, p]) => ({ label: w === 'final' ? 'F' : w === '0' ? 'P' : +w === postWeeks(s).conf ? 'CT' : w, title: w === 'final' ? 'Final poll' : w === '0' ? 'Preseason' : +w === postWeeks(s).conf ? 'After conference tournaments' : `Week ${w}`, rank: pollRankMap(p)[name] ?? null }));
  const history = Object.keys(ctx.league.seasons).map(Number).sort((a, b) => b - a).map(y => [y, ctx.league.seasons[y]]).filter(([, se]) => se.teams[name]).map(([y, se]) => [y, seasonSummary(se, name)]);
  const confs = Object.keys(ctx.league.conferences).filter(c => !ctx.league.conferences[c].retired);
  const tab = !inSeason && ui.teamTab === 'season' ? 'history' : ui.teamTab;
  app.innerHTML = `
    ${teamHero(s, name, t, rec, pr, r)}
    <nav class="team-tabs" aria-label="Team" style="--tc:${esc(heroColor(t))}">${Object.entries({ season: `${seasonLabel(s.year)} season`, history: 'Program history', h2h: 'Head-to-head' }).map(([k, l]) => `<a href="${teamHref(name)}" data-ttab="${k}" class="${tab === k ? 'active' : ''}">${l}</a>`).join('')}<span class="spacer"></span><a class="tt-all" href="#/teams">All teams</a></nav>
    ${tab === 'history' ? teamHistoryTab(name, t, history) : tab === 'h2h' ? teamH2HTab(name) : `
    ${inSeason ? '' : `<div class="hint" style="margin-bottom:14px">${esc(name)} isn't in the ${seasonLabel(s.year)} season. See Program history for its dynasty record.</div>`}
      <div class="card team-ratings"><h2>Ratings</h2>
        ${ratingBar('OFF', t.off, t.color, t.base?.off)}${ratingBar('ST', t.pit, t.color, t.base?.pit)}${ratingBar('DEF', t.def, t.color, t.base?.def)}${ratingBar('OVR', ovr(t), t.color, t.base ? ovrOf(t.base) : null)}
        <p class="small muted" style="margin:6px 0 0">Change since the preseason, from results so far. Ratings rise with wins over better teams and fall with losses to weaker ones.</p>
        ${inSeason ? `<div class="row" style="margin-top:10px">${['off', 'pit', 'def'].map(k => `<label class="field" style="width:80px">${RL[k]} <input type="number" min="40" max="99" data-r="${k}" value="${t[k]}"></label>`).join('')}</div>` : ''}
      </div>
    ${t.units?.length ? (() => {
        const rows = [...t.units].sort((a, b) => (a.kind === 'transfer') - (b.kind === 'transfer') || b.year - a.year).map(u => { const x = describeUnit(u, s.year); return `<tr><td>${esc(x.title)}${x.sub ? ` <span class="muted small">· ${esc(x.sub)}</span>` : ''}</td><td class="num">+${x.add.toFixed(1)}</td><td class="muted small">${x.yearsLeft > 1 ? `${x.yearsLeft} seasons left` : 'Final season'}</td></tr>`; }).join('');
        const tr = s.recruiting?.portal || [], out = tr.filter(e => e.from === name), inn = tr.filter(e => e.to === name);
        return `<div class="card team-pipeline" style="margin-top:16px"><h2>Roster pipeline</h2><div class="table-wrap"><table class="rec-table"><thead><tr><th>Group</th><th class="num" title="Rating points it adds this season (a class adds 35% as freshmen, 70% as sophomores, all of it after that)">Adds</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
          ${out.length || inn.length ? `<p class="small" style="margin:8px 0 0">${inn.length ? `<span class="good">Portal in:</span> ${inn.map(e => `${starsLabel(e.stars)} ${POS[e.pos]} from ${esc(e.from)}`).join(', ')}` : ''}${inn.length && out.length ? ' · ' : ''}${out.length ? `<span class="bad">Portal out:</span> ${out.map(e => `${starsLabel(e.stars)} ${POS[e.pos]} to ${esc(e.to)}`).join(', ')}` : ''}</p>` : ''}
          <p class="small muted" style="margin:6px 0 0">Recruiting classes and transfers on the team. Each offseason the ratings move toward what this talent supports, so a strong pipeline keeps a team good.</p></div>`;
      })() : ''}
    <div class="card team-sched" style="margin-top:16px"><h2>Schedule & results</h2>${teamScheduleRows(s, name, t, games)}</div>
    ${pollPts.length ? `<div class="card" style="margin-top:16px"><h2>Poll history</h2>${pollChart(pollPts, t.color === '#000000' || t.color === '#FFFFFF' ? t.altColor : t.color)}</div>` : ''}
    ${inSeason ? `<div class="card" style="margin-top:16px"><h2>Commissioner edits</h2>
      <div class="row"><label class="field" style="flex:2;min-width:160px">School <input type="text" id="e-school" value="${esc(name)}"></label>
        <label class="field" style="flex:1;min-width:120px">Mascot <input type="text" id="e-mascot" value="${esc(t.mascot || '')}"></label>
        <label class="field" style="flex:1;min-width:180px">Head coach ${coachSelect(s.teams, name, 'data-ecoach')}</label>
        <label class="field" style="width:90px">Abbr. <input type="text" id="e-abbr" maxlength="5" value="${esc(t.abbr || '')}"></label>
        <label class="field" style="flex:1;min-width:140px">Conference <select id="e-conf">${confs.map(c => `<option ${c === t.conference ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
        <label class="field">Color <input type="color" id="e-color" value="${esc(t.color)}"></label><label class="field">Alt color <input type="color" id="e-alt" value="${esc(t.altColor)}"></label></div>
      <div class="row" style="margin-top:10px"><label class="field" style="flex:2;min-width:200px">Home field <input type="text" id="e-stadium" placeholder="e.g. Rec Hall" value="${esc(t.stadium || '')}"></label>
        <label class="field" style="flex:1;min-width:160px">City <input type="text" id="e-city" placeholder="e.g. University Park, Pa." value="${esc(t.city || '')}"></label></div>
      <div class="row" style="margin-top:10px"><label class="field" style="flex:1;min-width:220px">Logo image link <input type="text" id="e-logo" placeholder="https://…" value="${esc(t.logoOverride && !t.logoOverride.startsWith('data:') ? t.logoOverride : '')}"></label>
        <label class="btn" style="align-self:flex-end">Upload logo <input type="file" id="e-file" accept="image/*" hidden></label>
        ${t.logoOverride ? '<button class="btn" id="e-clearlogo" style="align-self:flex-end">Use default logo</button>' : ''}</div>
      <div class="row" style="margin-top:12px"><button class="btn primary" id="e-save">Save changes</button><span class="spacer"></span><button class="btn danger" id="e-remove">Remove from ${seasonLabel(s.year)}</button></div>
    </div>` : ''}`}`;

  $$('[data-ttab]').forEach(a => (a.onclick = e => { e.preventDefault(); ui.teamTab = a.dataset.ttab; renderTeamPage(name); }));
  $$('[data-g]').forEach(rw => (rw.onclick = e => { if (!e.target.closest('a')) openGame(Number(rw.dataset.g)); }));
  $$('.ts2-row[data-g]').forEach(rw => (rw.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openGame(Number(rw.dataset.g)); } }));
  $$('[data-box]').forEach(a => (a.onclick = e => { e.preventDefault(); e.stopPropagation(); openGame(Number(a.dataset.box)); }));
  if (tab === 'h2h') {
    bindSort(ui.h2hSort, () => renderTeamPage(name));
    $$('[data-h2hf]').forEach(b => (b.onclick = () => { ui.h2hFilter = b.dataset.h2hf; renderTeamPage(name); }));
  }
  if (!inSeason || tab !== 'season') return;
  $$('[data-r]').forEach(inp => (inp.onchange = () => { setRating(t, inp.dataset.r, rate(inp.value)); changed(); }));
  bindCoachSelects(s.teams, 'data-ecoach');
  const applyLogo = url => { for (const se of Object.values(ctx.league.seasons)) if (se.teams[name]) se.teams[name].logoOverride = url; };
  $('#e-file').onchange = async e => {
    try { applyLogo(await imageFileToDataUrl(e.target.files[0])); changed({ progress: false }); toast('Logo updated.'); } catch (err) { toast(err.message, true); }
  };
  if ($('#e-clearlogo')) $('#e-clearlogo').onclick = () => { applyLogo(null); changed({ progress: false }); };
  $('#e-save').onclick = () => {
    const v = id => $(id).value.trim();
    Object.assign(t, { mascot: v('#e-mascot'), abbr: v('#e-abbr').toUpperCase() || t.abbr, conference: v('#e-conf'), color: v('#e-color'), altColor: v('#e-alt'), stadium: v('#e-stadium'), city: v('#e-city') });
    if (v('#e-logo')) applyLogo(v('#e-logo'));
    const newName = v('#e-school');
    try { if (newName !== name) { renameTeam(ctx.league, s, name, newName); location.hash = teamHref(newName); } } catch (e) { return toast(e.message, true); }
    changed({ progress: false }); toast('Saved.');
  };
  $('#e-remove').onclick = () => {
    if (!confirm(`Remove ${name} from the ${seasonLabel(s.year)} season? Its unplayed games are deleted; games already played stay in the record.`)) return;
    removeTeam(s, name); location.hash = '#/teams'; changed();
  };
}

// ---------- Coaches ----------

function coachCareers() {
  const L = ctx.league, out = {};
  for (const c of Object.values(L.coaches || {})) out[c.id] = { ...c, w: 0, l: 0, t: 0, seasons: [], ct: 0, ncaa: 0, mcws: 0, titles: 0 };
  for (const y of Object.keys(L.seasons).map(Number).sort((a, b) => a - b)) {
    const se = L.seasons[y], recs = records(se);
    for (const t of Object.values(se.teams)) {
      const c = out[t.coachId];
      if (!c) continue;
      c.w += recs[t.school].w; c.l += recs[t.school].l; c.t += recs[t.school].t;
      c.seasons.push({ y, school: t.school });
      if (se.post?.confT?.[t.conference]?.champion === t.school) c.ct++;
      if (se.post?.field?.some(f => f.team === t.school)) c.ncaa++;
      if (wsTeams(se).includes(t.school)) c.mcws++;
      if (se.post?.champion === t.school) c.titles++;
    }
  }
  return out;
}

function stints(seasons) {
  const out = [];
  for (const x of seasons) {
    const last = out[out.length - 1];
    if (last && last.school === x.school && last.to === x.y - 1) last.to = x.y; else out.push({ school: x.school, from: x.y, to: x.y });
  }
  return out.map(s => `${esc(s.school)} (${seasonSpan(s.from, s.to)})`).join(', ');
}

const fmtPctLocal = x => x.toFixed(3).replace(/^0/, '');

export const coachHref = id => `#/coach/${encodeURIComponent(id)}`;
const coachLink = (id, style = '') => id && ctx.league.coaches?.[id] ? `<a class="team-link" href="${coachHref(id)}"${style ? ` style="${style}"` : ''}>${esc(coachName(ctx.league, id))}</a>` : '';

export function renderCoachPage(id) {
  const L = ctx.league, c = L.coaches?.[id];
  if (!c) { app.innerHTML = `<div class="empty">That coach isn't in this dynasty. <a href="#/coaches">All coaches</a></div>`; return; }
  const cur = L.seasons[L.currentYear];
  const teamsNow = L.draft && cur.phase === 'complete' ? L.draft.teams : cur.teams;
  const now = coachSchool(teamsNow, id);
  const nowTeam = now ? teamsNow[now] : null;
  const rows = [];
  const tot = { w: 0, l: 0, cw: 0, cl: 0, reg: 0, ct: 0, ncaa: 0, mcws: 0, titles: 0, top: 0 };
  for (const y of Object.keys(L.seasons).map(Number).sort((a, b) => b - a)) {
    const se = L.seasons[y];
    const t = Object.values(se.teams).find(x => x.coachId === id);
    if (!t) continue;
    const h = seasonSummary(se, t.school);
    if (!h) continue;
    tot.w += h.rec.w; tot.l += h.rec.l; tot.cw += h.rec.cw; tot.cl += h.rec.cl;
    if (h.regChamp) tot.reg++; if (h.tChamp) tot.ct++;
    if (se.post?.field?.some(f => f.team === t.school)) tot.ncaa++;
    if (wsTeams(se).includes(t.school)) tot.mcws++;
    if (se.post?.champion === t.school) tot.titles++;
    if (h.finalRank) tot.top++;
    rows.push({ y, t, h, inProgress: se.phase !== 'complete' });
  }
  const pctTxt = (w, l) => (w + l ? (w / (w + l)).toFixed(3).replace(/^0/, '') : '—');
  const color = nowTeam?.color || '#2c3442';
  app.innerHTML = `
    <div class="team-hero" style="--tc:${esc(color)};--ta:${esc(nowTeam?.altColor || '#8892a0')};color:${esc(readableOn(color, null))}">
      <div class="team-hero-logo">${nowTeam ? logoImg(nowTeam, 64) : '<span class="coach-initials">' + esc(c.name.split(/\s+/).map(w => w[0]).join('').slice(0, 2)) + '</span>'}</div>
      <div style="flex:1;min-width:200px">
        <div class="team-hero-name">${esc(c.name)}</div>
        <div class="team-hero-sub">${now ? `Head coach, <a href="${teamHref(now)}" style="color:inherit">${esc(now)}</a>` : 'Available — not leading a program'} · ${rows.length} season${rows.length === 1 ? '' : 's'} · ${tot.w}-${tot.l} career</div>
      </div>
      <a class="btn" href="#/coaches">All coaches</a>
    </div>
    <div class="kpis kpis-sm">
      <div class="kpi"><div class="v">${tot.w}-${tot.l}</div><div class="l">Career record</div></div>
      <div class="kpi"><div class="v">${pctTxt(tot.w, tot.l)}</div><div class="l">Win pct</div></div>
      <div class="kpi"><div class="v">${tot.cw}-${tot.cl}</div><div class="l">Conference record</div></div>
      <div class="kpi"><div class="v">${tot.reg}</div><div class="l">Regular-season titles</div></div>
      <div class="kpi"><div class="v">${tot.ct}</div><div class="l">Conf. tournament titles</div></div>
      <div class="kpi"><div class="v">${tot.ncaa}</div><div class="l">National Tournaments</div></div>
      <div class="kpi"><div class="v">${tot.mcws}</div><div class="l">semifinal trips</div></div>
      <div class="kpi"><div class="v">${tot.titles}${tot.titles ? ' 🏆' : ''}</div><div class="l">National titles</div></div>
    </div>
    <div class="card"><h2>Season by season</h2><div class="table-wrap"><table>
      <thead><tr><th>Season</th><th>Program</th><th>Conference</th><th class="num">Record</th><th class="num">Conf</th><th>Conference finish</th><th>Postseason</th><th class="num">Final rank</th></tr></thead>
      <tbody>${rows.map(({ y, t, h, inProgress }) => `<tr><td>${seasonLabel(y)}${inProgress ? ' <span class="muted small">(in progress)</span>' : ''}</td><td>${team(t.school, { rank: false })}</td><td>${confLogo(t.conference, 18)} <span class="small">${esc(t.conference)}</span></td>
        <td class="num">${h.rec.w}-${h.rec.l}</td><td class="num">${h.rec.cw}-${h.rec.cl}</td>
        <td>${h.pos && h.rec.cw + h.rec.cl + (h.rec.ct || 0) ? `${h.pos} of ${h.confSize}` : ''}${h.regChamp && !inProgress ? ` <span class="badge">Reg. season ${h.regShared ? 'co-champ' : 'champ'}</span>` : ''}${h.tChamp ? ' <span class="badge gold">Tournament champ</span>' : ''}</td>
        <td>${finishCell(y, h)}</td><td class="num">${h.finalRank ?? '<span class="muted">NR</span>'}</td></tr>`).join('') || '<tr><td colspan="8" class="muted">No seasons as a head coach yet.</td></tr>'}</tbody></table></div></div>
    <div class="card" style="margin-top:16px"><h2>Commissioner edits</h2>
      <div class="row"><button class="btn" id="cp-rename">Rename coach</button>
      ${now ? '' : `<label class="field" style="min-width:220px">Hire as head coach of <select id="cp-hire"><option value="">Choose a program…</option>${Object.values(teamsNow).sort((a, b) => a.school.localeCompare(b.school)).map(t => `<option value="${esc(t.school)}">${esc(t.school)}${t.coachId ? ` (replaces ${esc(coachName(L, t.coachId))})` : ' (open job)'}</option>`).join('')}</select></label>`}</div>
      <p class="small muted">${L.draft && cur.phase === 'complete' ? `Hiring here applies to the ${seasonLabel(L.draft.year)} season being set up in the Offseason.` : 'Hiring here applies to the current season.'}</p></div>`;
  $('#cp-rename').onclick = async () => { const n = await askCoachName('Rename coach', c.name); if (n) { c.name = n; changed({ progress: false }); } else ctx.render(); };
  if ($('#cp-hire')) $('#cp-hire').onchange = e => {
    const school = e.target.value; if (!school) return;
    const replaced = teamsNow[school].coachId;
    hireCoach(teamsNow, school, id);
    changed({ progress: false });
    toast(`${c.name} is now ${school}'s head coach${replaced ? `; ${coachName(L, replaced)} is available` : ''}.`);
  };
}

export function renderCoaches() {
  const L = ctx.league, cur = L.seasons[L.currentYear];
  const teamsNow = L.draft && cur.phase === 'complete' ? L.draft.teams : cur.teams;
  const st = ui.coachSort;
  const all = Object.values(coachCareers()).map(c => ({ ...c, now: coachSchool(teamsNow, c.id) }));
  const val = (c, k) => ({ name: c.name, now: c.now ? 1e6 + c.w : c.w, seasons: c.seasons.length, w: c.w, pct: c.w + c.l + (c.t || 0) ? (c.w + (c.t || 0) / 2) / (c.w + c.l + (c.t || 0)) : null, ct: c.ct, ncaa: c.ncaa, mcws: c.mcws, titles: c.titles })[k];
  const careers = sortBy(all.sort((a, b) => a.name.localeCompare(b.name)), st, val);
  app.innerHTML = `
    <div class="section-head"><h1>Coaches</h1><span class="muted">${careers.filter(c => c.now).length} head coaches · ${careers.filter(c => !c.now).length} available</span><span class="spacer"></span><button class="btn primary" id="co-add">+ Add coach</button></div>
    <div class="hint">Coaches are people in the dynasty. Change a program's coach from the Teams page, the team's page, or the Offseason. Picking a coach who leads another program hires them away and leaves that job open. Coaches without a job stay here as available.</div>
    <div class="card" style="margin-top:14px"><div class="table-wrap"><table>
      <thead><tr>${sortTh(st, 'name', 'Coach', { num: false, text: true })}${sortTh(st, 'now', 'Now', { num: false, title: 'Head coaches first, then available' })}${sortTh(st, 'seasons', 'Seasons')}${sortTh(st, 'w', 'W-L', { title: 'Sort by wins' })}${sortTh(st, 'pct', 'Pct')}${sortTh(st, 'ct', 'Conf. tourney titles')}${sortTh(st, 'ncaa', 'Nat. Tourn.', { title: 'AAU National Tournaments' })}${sortTh(st, 'mcws', 'Semifinals')}${sortTh(st, 'titles', 'Natl. titles')}<th>Career</th><th></th></tr></thead>
      <tbody>${careers.map(c => `<tr><td><b>${coachLink(c.id)}</b></td><td>${c.now ? team(c.now, { rank: false }) : '<span class="badge">Available</span>'}</td>
        <td class="num">${c.seasons.length}</td><td class="num">${c.w}-${c.l}</td><td class="num">${c.w + c.l + (c.t || 0) ? fmtPctLocal((c.w + (c.t || 0) / 2) / (c.w + c.l + (c.t || 0))) : '—'}</td>
        <td class="num">${c.ct || ''}</td><td class="num">${c.ncaa || ''}</td><td class="num">${c.mcws || ''}</td><td class="num">${c.titles ? `<b>${c.titles}</b> 🏆` : ''}</td>
        <td class="small muted">${stints(c.seasons) || 'No seasons yet'}</td>
        <td class="num" style="white-space:nowrap"><button class="btn sm" data-rename="${c.id}">Rename</button>${!c.now && !c.seasons.length ? ` <button class="btn sm danger" data-cdel="${c.id}">Delete</button>` : ''}</td></tr>`).join('')}</tbody></table></div></div>`;
  bindSort(st, renderCoaches);
  $('#co-add').onclick = async () => { const n = await askCoachName('Add a coach'); if (n) { newCoach(L, n); changed({ progress: false }); toast(`${n} added as an available coach.`); } else ctx.render(); };
  $$('[data-rename]').forEach(b => (b.onclick = async () => { const c = L.coaches[b.dataset.rename]; const n = await askCoachName('Rename coach', c.name); if (n) { c.name = n; changed({ progress: false }); } else ctx.render(); }));
  $$('[data-cdel]').forEach(b => (b.onclick = () => { delete L.coaches[b.dataset.cdel]; changed({ progress: false }); }));
}

// ---------- Conferences ----------

export function renderConferences() {
  const s = S(), recs = cache.recs();
  const confs = Object.keys(ctx.league.conferences).filter(c => !ctx.league.conferences[c].retired && (!isIndependent(c) || Object.values(s.teams).some(t => t.conference === c)));
  app.innerHTML = `
    <div class="section-head"><h1>Conferences</h1><span class="spacer"></span><button class="btn primary" id="c-add">+ Add conference</button></div>
    <div class="grid">${confs.map(c => {
      const ts = Object.values(s.teams).filter(t => t.conference === c);
      const avg = ts.length ? Math.round(ts.reduce((a, t) => a + ovr(t), 0) / ts.length) : '—';
      const st = ts.length ? confStandings(s, c, records(s, g => g.type === 'regular')) : [];
      const ch = s.post?.confT?.[c]?.champion;
      return `<a class="card conf-card" href="${confHref(c)}"><div class="row" style="flex-wrap:nowrap">${confLogo(c, 44)}<div style="min-width:0"><h2 style="margin:0">${esc(c)}</h2><div class="muted small">${ts.length} teams · avg OVR ${avg}</div></div></div>
        <div class="small" style="margin-top:10px">${st[0] && st[0].cw + st[0].cl + (st[0].ct || 0) ? `Leader: <b>${esc(st[0].team)}</b> ${st[0].cw}-${st[0].cl}` : 'No conference games yet'}${ch ? ` · Tournament champion: <b>${esc(ch)}</b>` : ''}</div></a>`;
    }).join('')}</div>`;
  $('#c-add').onclick = () => conferenceForm();
}

export function renderConferencePage(c) {
  const s = S(), info = ctx.league.conferences[c];
  if (!info) { app.innerHTML = `<div class="empty">No conference called ${esc(c)}. <a href="#/conferences">All conferences</a></div>`; return; }
  const recs = cache.recs(), reg = records(s, g => g.type === 'regular');
  const st = confStandings(s, c, reg);
  const years = Object.keys(ctx.league.seasons).map(Number).sort((a, b) => b - a);
  const NCAA_TYPES = new Set(['regional', 'super', 'mcws']);
  const members = {}, vsConf = {};
  let ncW = 0, ncL = 0, ncT = 0, totBids = 0, titles = 0;
  const hist = years.map(y => {
    const se = ctx.league.seasons[y];
    const inC = new Set(Object.values(se.teams).filter(t => t.conference === c).map(t => t.school));
    if (!inC.size) return null;
    const rg = records(se, g => g.type === 'regular');
    const all = records(se);
    const bids = (se.post?.field || []).filter(f => f.conf === c);
    const finishes = bids.map(f => ({ team: f.team, finish: postseasonFinish(se, f.team) })).filter(x => x.finish);
    const order = ['National champion', 'National runner-up', 'Semifinals', 'Quarterfinals', 'Round of 16', 'National Tournament'];
    finishes.sort((x, z) => order.indexOf(x.finish) - order.indexOf(z.finish));
    // Results against other conferences, and in the NCAA tournament.
    let w = 0, l = 0, tt = 0, nw = 0, nl = 0, nt = 0;
    for (const g of se.games) {
      if (!isFinal(g)) continue;
      const hIn = inC.has(g.home), aIn = inC.has(g.away);
      if (hIn === aIn) continue;
      const mine = hIn ? g.home : g.away, opp = hIn ? g.away : g.home;
      const res = resultFor(g, mine);
      res === 'W' ? w++ : res === 'L' ? l++ : tt++;
      if (NCAA_TYPES.has(g.type)) res === 'W' ? nw++ : res === 'L' ? nl++ : nt++;
      const oc = se.teams[opp]?.conference || 'Other';
      const v = (vsConf[oc] ||= { w: 0, l: 0, t: 0 }); res === 'W' ? v.w++ : res === 'L' ? v.l++ : v.t++;
    }
    ncW += w; ncL += l; ncT += tt; totBids += bids.length;
    if (se.post?.champion && inC.has(se.post.champion)) titles++;
    const regChamps = regSeasonChamps(se, c, rg, rating(se, g => g.type === 'regular'));
    const regDone = se.games.some(g => g.type === 'regular') && se.games.filter(g => g.type === 'regular').every(isFinal);
    const tChamp = se.post?.confT?.[c]?.champion;
    for (const t of inC) {
      const m = (members[t] ||= { team: t, seasons: 0, cw: 0, cl: 0, ct: 0, w: 0, l: 0, t: 0, reg: 0, tour: 0, ncaa: 0, mcws: 0, first: y, last: y });
      m.seasons++; m.first = Math.min(m.first, y); m.last = Math.max(m.last, y); m.cw += rg[t]?.cw || 0; m.cl += rg[t]?.cl || 0; m.ct += rg[t]?.ct || 0; m.w += all[t]?.w || 0; m.l += all[t]?.l || 0; m.t += all[t]?.t || 0;
      if (regDone && regChamps.includes(t)) m.reg++;
      if (tChamp === t) m.tour++;
      if (bids.some(f => f.team === t) && se.post?.regionals) m.ncaa++;
      if (wsTeams(se).includes(t)) m.mcws++;
    }
    return { y, reg: regDone ? regChamps : [], regRec: t => `${rg[t].cw}-${rg[t].cl}`, tChamp, host: se.post?.confT?.[c]?.host || se.confHosts?.[c], tKind: se.post?.confT?.[c]?.kind,
      w, l, t: tt, nw, nl, nt, bids: bids.length, best: finishes[0], size: inC.size, inProgress: se.phase !== 'complete' };
  }).filter(Boolean);
  const wl = (w, l, t = 0) => `${w}-${l}-${t}${w + l + t ? ` <span class="muted small">${fmtPct((w + t / 2) / (w + l + t))}</span>` : ''}`;
  // Members, current and former, in two sortable tables (one sort for both).
  const ms = ui.memberSort;
  const cpct = m => (m.cw + m.cl + (m.ct || 0) ? (m.cw + (m.ct || 0) / 2) / (m.cw + m.cl + (m.ct || 0)) : 0), opct = m => (m.w + m.l + (m.t || 0) ? (m.w + (m.t || 0) / 2) / (m.w + m.l + (m.t || 0)) : 0);
  const mval = (m, k) => ({ team: m.team, years: m.first, seasons: m.seasons, conf: cpct(m), overall: opct(m), reg: m.reg, tour: m.tour, ncaa: m.ncaa, mcws: m.mcws, titles: m.reg + m.tour + cpct(m) / 10 })[k];
  const ordered = sortBy(Object.values(members), ms, mval);
  const memberRows = ordered.filter(m => s.teams[m.team]?.conference === c), formerRows = ordered.filter(m => s.teams[m.team]?.conference !== c);
  const yearsOf = m => seasonSpan(m.first, m.last);
  const memberTable = rows => `<div class="table-wrap"><table class="members-table"><thead><tr>${sortTh(ms, 'team', 'Team', { num: false, text: true })}${sortTh(ms, 'years', 'Years', { num: false, title: 'Sort by first season in the conference' })}${sortTh(ms, 'seasons', 'Seasons')}${sortTh(ms, 'conf', 'Conf W-L', { title: 'Sort by conference winning percentage' })}${sortTh(ms, 'overall', 'Overall', { title: 'Sort by winning percentage' })}${sortTh(ms, 'reg', 'Reg. titles')}${sortTh(ms, 'tour', 'Tourn. titles')}${sortTh(ms, 'ncaa', 'Nat. Tourn.', { title: 'AAU National Tournaments' })}${sortTh(ms, 'mcws', 'Semifinals')}</tr></thead><tbody>
      ${rows.map(m => `<tr><td>${team(m.team, { rank: false })}</td><td class="small">${yearsOf(m)}</td><td class="num">${m.seasons}</td><td class="num"><b>${m.cw}-${m.cl}</b> <span class="muted small">${m.cw + m.cl + (m.ct || 0) ? fmtPct((m.cw + (m.ct || 0) / 2) / (m.cw + m.cl + (m.ct || 0))) : ''}</span></td><td class="num">${m.w}-${m.l}</td><td class="num">${m.reg || ''}</td><td class="num">${m.tour || ''}</td><td class="num">${m.ncaa || ''}</td><td class="num">${m.mcws || ''}</td></tr>`).join('')}</tbody></table></div>`;
  const vsRows = Object.entries(vsConf).sort((x, z) => (z[1].w + z[1].l + (z[1].t || 0)) - (x[1].w + x[1].l + (x[1].t || 0)));
  app.innerHTML = `
    <div class="conf-hero" style="border-bottom-color:${esc(info.color)}"><div class="conf-hero-logo">${confLogo(c, 76)}</div><div style="flex:1"><div class="team-hero-name">${esc(c)}</div><div class="team-hero-sub">${st.length} teams</div></div><a class="btn" href="#/conferences">All conferences</a></div>
    <div class="kpis">
      <div class="kpi"><div class="v">${hist.length}</div><div class="l">Season${hist.length === 1 ? '' : 's'} in the dynasty</div></div>
      <div class="kpi"><div class="v">${ncW}-${ncL}-${ncT}</div><div class="l">Against other conferences${ncW + ncL + ncT ? ` (${fmtPct((ncW + ncT / 2) / (ncW + ncL + ncT))})` : ''}</div></div>
      <div class="kpi"><div class="v">${totBids}</div><div class="l">National Tournament bids</div></div>
      <div class="kpi"><div class="v">${titles}</div><div class="l">National title${titles === 1 ? '' : 's'}</div></div>
    </div>
    <div class="grid">
      <div class="card"><h2>${seasonLabel(s.year)} standings</h2><div class="table-wrap"><table><thead><tr><th></th><th>Team</th><th class="num">Conf</th><th class="num">Overall</th><th class="num">OVR</th></tr></thead><tbody>
        ${st.map((x, i) => `<tr><td class="num muted">${i + 1}</td><td>${team(x.team)}</td><td class="num"><b>${x.cw}-${x.cl}</b></td><td class="num">${recs[x.team].w}-${recs[x.team].l}</td><td class="num">${ovr(s.teams[x.team])}</td></tr>`).join('')}</tbody></table></div></div>
      <div class="card"><h2>Against other conferences</h2>${vsRows.length ? `<div class="table-wrap"><table><thead><tr><th>Opponent</th><th class="num">W-L</th><th class="num">Pct</th></tr></thead><tbody>
        ${vsRows.map(([oc, v]) => `<tr><td>${ctx.league.conferences[oc] ? `<a class="conf-cell" href="${confHref(oc)}">${confLogo(oc, 18)}<span>${esc(oc)}</span></a>` : esc(oc)}</td><td class="num">${v.w}-${v.l}</td><td class="num">${fmtPct(v.w / ((v.w + v.l + (v.t || 0)) || 1))}</td></tr>`).join('')}</tbody></table></div>
        <p class="small muted">Every game against a team from another conference, postseason included, all seasons.</p>` : '<p class="muted">No games against other conferences yet.</p>'}</div>
    </div>
    <div class="card" style="margin-top:16px"><h2>Champions by season</h2><div class="table-wrap"><table class="champ-table"><thead><tr><th>Season</th><th>Regular season</th><th>Tournament</th><th>Host</th><th class="num">vs. other conf.</th><th class="num">Nat. Tourn. bids</th><th class="num">Nat. Tourn. W-L</th><th>Best finish</th></tr></thead><tbody>
      ${hist.map(h => `<tr><td><b>${h.y}</b>${h.inProgress ? '<div class="small muted">In progress</div>' : ''}</td>
        <td>${h.reg.length ? `<div class="stack-tight">${h.reg.map(t => `<span>${team(t, { rank: false })} <span class="muted small">${h.regRec(t)}</span></span>`).join('')}</div>${h.reg.length > 1 ? '<div class="small muted">Shared</div>' : ''}` : '<span class="muted">—</span>'}</td>
        <td>${h.tChamp ? team(h.tChamp, { rank: false }) : '<span class="muted">—</span>'}${h.tKind ? `<div class="small muted">${confFormatName(h.tKind)}</div>` : ''}</td>
        <td class="small">${h.host ? esc(h.host) : '<span class="muted">—</span>'}</td>
        <td class="num">${wl(h.w, h.l, h.t)}</td><td class="num">${h.bids || '<span class="muted">0</span>'}</td><td class="num">${h.nw + h.nl + (h.nt || 0) ? `${h.nw}-${h.nl}` : '<span class="muted">—</span>'}</td>
        <td>${h.best ? `${team(h.best.team, { rank: false, size: 16 })}<div class="small muted">${esc(h.best.finish)}</div>` : '<span class="muted">—</span>'}</td></tr>`).join('')}</tbody></table></div></div>
    <div class="card" style="margin-top:16px"><h2>Members, all-time</h2>${memberRows.length ? memberTable(memberRows) : `<p class="muted">No current members.</p>`}
      ${formerRows.length ? `<h2 class="former-head">Former members</h2>${memberTable(formerRows)}` : ''}
      <p class="small muted">Counts only the seasons each team spent in the ${esc(c)}. Shared regular-season titles count for each co-champion. Click a column header to sort both lists (click again to flip it).</p></div>
    <div class="card" style="margin-top:16px"><h2>Commissioner edits</h2>
      <div class="row"><label class="field" style="flex:1;min-width:160px">Name <input type="text" id="ce-name" value="${esc(c)}" ${isIndependent(c) ? 'disabled title="Reserved for teams without a conference"' : ''}></label>
        <label class="field" style="width:90px">Abbr. <input type="text" id="ce-abbr" maxlength="5" value="${esc(info.abbr || '')}"></label>
        <label class="field">Color <input type="color" id="ce-color" value="${esc(info.color || '#555555')}"></label>
        <label class="field" style="flex:2;min-width:220px">Logo image link <input type="text" id="ce-logo" placeholder="https://…" value="${esc(info.logo && !info.logo.startsWith('data:') ? info.logo : '')}"></label>
        <label class="btn" style="align-self:flex-end">Upload logo <input type="file" id="ce-file" accept="image/*" hidden></label>
        ${info.logo ? '<button class="btn" id="ce-clear" style="align-self:flex-end">Remove logo</button>' : ''}</div>
      <div class="row" style="margin-top:12px"><button class="btn primary" id="ce-save">Save changes</button><span class="spacer"></span>${isIndependent(c) ? '' : '<button class="btn danger" id="ce-del">Delete conference</button>'}</div></div>`;
  bindSort(ui.memberSort, () => renderConferencePage(c));
  $('#ce-file').onchange = async e => { try { info.logo = await imageFileToDataUrl(e.target.files[0]); changed({ progress: false }); toast('Logo updated.'); } catch (err) { toast(err.message, true); } };
  if ($('#ce-clear')) $('#ce-clear').onclick = () => { delete info.logo; changed({ progress: false }); };
  $('#ce-save').onclick = () => {
    info.abbr = $('#ce-abbr').value.trim().toUpperCase() || info.abbr;
    info.color = $('#ce-color').value;
    if ($('#ce-logo').value.trim()) info.logo = $('#ce-logo').value.trim();
    const nn = $('#ce-name').value.trim();
    try { if (nn !== c) { renameConference(ctx.league, c, nn); location.hash = confHref(nn); } } catch (e) { return toast(e.message, true); }
    changed({ progress: false }); toast('Saved.');
  };
  if ($('#ce-del')) $('#ce-del').onclick = () => {
    try { deleteConference(ctx.league, s, c); } catch (e) { return toast(e.message, true); }
    location.hash = '#/conferences'; changed({ progress: false });
  };
}

// ---------- History ----------

const histTabs = () => $$('[data-htab]').forEach(a => (a.onclick = e => { e.preventDefault(); ui.histTab = a.dataset.htab; renderHistory(); }));
export function renderHistory() {
  const tabs = `<div class="steps">${[['champions', 'Champions'], ['recruiting', 'Recruiting']].map(([k, l]) => `<a href="#/history" data-htab="${k}" class="${ui.histTab === k ? 'active' : ''}">${l}</a>`).join('')}</div>`;
  if (ui.histTab === 'recruiting') return renderRecruitingHistory(tabs);
  const years = Object.keys(ctx.league.seasons).map(Number).sort((a, b) => b - a);
  app.innerHTML = `<div class="section-head"><h1>Dynasty history</h1></div>${tabs}
    <div class="card" style="margin-top:12px"><div class="table-wrap"><table><thead><tr><th>Season</th><th>National champion</th><th>Runner-up</th><th>Semifinalists</th><th>Final top 5</th><th>Conference tournament champions</th></tr></thead><tbody>
    ${years.map(y => {
      const se = ctx.league.seasons[y], p = se.post || {};
      const top5 = se.polls?.final?.ranks.slice(0, 5).map(x => x.team) || [];
      return `<tr><td><b>${seasonLabel(y)}</b></td><td>${p.champion ? team(p.champion, { rank: false }) : '<span class="muted">In progress</span>'}</td><td>${p.runnerUp ? esc(p.runnerUp) : ''}</td>
        <td class="small">${wsTeams(se).map(esc).join(', ')}</td><td class="small">${top5.map((t, i) => `${i + 1}. ${esc(t)}`).join('<br>')}</td>
        <td class="small">${Object.values(p.confT || {}).map(ev => `${esc(ev.conf)}: ${esc(ev.champion || '—')}`).join('<br>')}</td></tr>`;
    }).join('')}</tbody></table></div></div>`;
  histTabs();
}

// Recruiting history (the owner's ask, Nov. 2026): every season's class
// rankings and transfer portal, as saved when the season started
// (season.recruiting; seasons played before recruiting were filled in).
function renderRecruitingHistory(tabs) {
  const L = ctx.league;
  const years = Object.keys(L.seasons).map(Number).filter(y => L.seasons[y].recruiting?.classes).sort((a, b) => b - a);
  const head = `<div class="section-head"><h1>Dynasty history</h1></div>${tabs}`;
  if (!years.length) { app.innerHTML = `${head}<div class="empty">No recruiting classes yet.</div>`; histTabs(); return; }
  const y = years.includes(ui.recYear) ? ui.recYear : years[0], se = L.seasons[y], rc = se.recruiting;
  const info = s => se.teams[s] || teamInfo(s);
  const tm = s => (s ? `<span class="team">${info(s) ? logoImg(info(s), 18) : ''}<a href="${teamHref(s)}">${esc(s)}</a></span>` : '<span class="muted">—</span>');
  const cls = Object.entries(rc.classes).sort((a, b) => a[1].rank - b[1].rank);
  const row = ([s, c]) => `<tr><td class="num">${c.rank}</td><td>${tm(s)}</td><td>${se.teams[s] ? confLogo(se.teams[s].conference, 18) : ''}</td><td class="stars">${starsLabel(c.stars)}</td><td class="num">${c.value ?? ''}</td></tr>`;
  const portal = rc.portal || [];
  const top = years.map(x => [x, Object.entries(L.seasons[x].recruiting.classes).sort((a, b) => a[1].rank - b[1].rank).slice(0, 3)]);
  const tens = {};
  for (const x of years) for (const [s, c] of Object.entries(L.seasons[x].recruiting.classes)) if (c.rank <= 10) tens[s] = (tens[s] || 0) + 1;
  const leaders = Object.entries(tens).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 10);
  app.innerHTML = `${head}
    <div class="card" style="margin-top:12px"><div class="row" style="margin-bottom:8px"><h2 style="margin:0">${seasonLabel(y)} recruiting</h2><span class="spacer"></span><label class="field" style="margin:0">Season <select id="rec-year">${years.map(x => `<option value="${x}" ${x === y ? 'selected' : ''}>${seasonLabel(x)}</option>`).join('')}</select></label></div>
      ${rc.past ? `<p class="small muted" style="margin:0 0 8px">Filled in: ${y === years[years.length - 1] ? 'the dynasty\'s first classes, matched to each team\'s talent when it began' : 'this season was played before recruiting, so its classes were worked out from the season before'}. Portal moves weren't tracked.</p>` : ''}
      <div class="recruit-grid"><section><h3>Class rankings</h3><div class="table-wrap"><table class="rec-table"><thead><tr><th class="num">#</th><th>School</th><th>Conf</th><th>Class</th><th class="num" title="Rating points the class adds over its four years">Value</th></tr></thead><tbody>${cls.slice(0, 25).map(row).join('')}</tbody></table></div>${cls.length > 25 ? `<details><summary class="small">All ${cls.length} classes</summary><div class="table-wrap"><table class="rec-table"><tbody>${cls.slice(25).map(row).join('')}</tbody></table></div></details>` : ''}</section>
      <section><h3>Transfer portal</h3>${portal.length ? `<div class="table-wrap"><table class="rec-table"><thead><tr><th>Rating</th><th>Player</th><th>From</th><th>To</th></tr></thead><tbody>${portal.map(e => `<tr><td class="stars">${starsLabel(e.stars)}</td><td>${POS[e.pos]} <span class="muted small">(${RATING_LABEL[e.pos]} ${e.share}, through ${e.until})</span>${e.reason ? `<div class="small muted">${esc(e.reason)}</div>` : ''}</td><td>${tm(e.from)}</td><td>${tm(e.to)}</td></tr>`).join('')}</tbody></table></div>` : `<p class="muted small">${rc.past ? 'Not tracked for this season.' : 'Nobody moved through the portal.'}</p>`}</section></div></div>
    <div class="recruit-grid" style="margin-top:16px">
      <div class="card"><h2>Top classes by season</h2><div class="table-wrap"><table class="rec-table"><thead><tr><th>Season</th><th>No. 1</th><th>No. 2</th><th>No. 3</th></tr></thead><tbody>${top.map(([x, l]) => `<tr><td><a href="#/history" data-recyear="${x}">${seasonLabel(x)}</a></td>${l.map(([s, c]) => `<td>${tm(s)} <span class="stars small">${starsLabel(c.stars)}</span></td>`).join('')}</tr>`).join('')}</tbody></table></div></div>
      <div class="card"><h2>Most top-10 classes</h2><div class="table-wrap"><table class="rec-table"><thead><tr><th>School</th><th class="num">Top 10</th><th class="num">No. 1</th></tr></thead><tbody>${leaders.map(([s, n]) => `<tr><td>${tm(s)}</td><td class="num">${n}</td><td class="num">${years.filter(x => L.seasons[x].recruiting.classes[s]?.rank === 1).length}</td></tr>`).join('')}</tbody></table></div></div></div>
    ${L.draft?.plan ? `<p class="small muted" style="margin-top:12px">The ${seasonLabel(L.draft.year)} classes are on the Offseason page; they're saved here when the season starts.</p>` : ''}`;
  histTabs();
  $('#rec-year').onchange = e => { ui.recYear = Number(e.target.value); renderHistory(); };
  $$('[data-recyear]').forEach(a => (a.onclick = e => { e.preventDefault(); ui.recYear = Number(a.dataset.recyear); renderHistory(); window.scrollTo(0, 0); }));
}

// ---------- Settings ----------

// Rough games per team for the schedule settings: two a week, a single
// round robin in conference (at most `confMatches`), non-conference games in
// the weeks before, capped.
// Games a team plays in a season: its conference games plus non-conference
// games (a preseason tournament included) up to the cap.
function gamesEstimate(cs, cur) {
  const cap = cs.maxMatches ?? DEFAULT_MAX_MATCHES, max = cs.confMatches ?? DEFAULT_CONF_MATCHES;
  const n = {};
  for (const t of Object.values(cur.teams)) if (!isIndependent(t.conference)) n[t.conference] = (n[t.conference] || 0) + 1;
  const per = Object.values(n).map(k => Math.min(cap, confTarget(k, max) + Math.max(0, cap - confTarget(k, max))));
  if (!per.length) return `${cap}`;
  const lo = Math.min(...per), hi = Math.max(...per);
  return lo === hi ? `${lo}` : `${lo}–${hi}`;
}

// Football's field sizes: four brackets, one round a week.
const FOOTBALL_FIELDS = [[2, '8 teams: quarterfinals, semifinals, championship'], [3, '12 teams: the top 4 seeds wait a round'], [4, '16 teams: first round, quarterfinals, semifinals, championship'], [6, '24 teams: the top 8 seeds wait a round (the FCS format)'], [8, '32 teams: four rounds before the semifinals']];
export function renderSettings() {
  const L = ctx.league, s = S(), st = s.settings;
  const isCurrent = L.viewYear === L.currentYear;
  const cur = L.seasons[L.currentYear], cs = cur.settings;
  const saved = { ...DEFAULT_NCAA, ...(cs.ncaa || {}) };
  const nc = ui.ncaaDraft || saved;
  const ncDirty = ['regionals', 'perRegional', 'wsSize'].some(k => (k === 'homeSites' ? !!nc[k] !== !!saved[k] : (nc[k] ?? 1) !== (saved[k] ?? 1)));
  const probs = ncaaProblems(nc, Object.keys(cur.teams).length);
  const autoCount = aqConferences(cur).length;
  if (autoCount > fieldSize(nc)) probs.push(`There are ${autoCount} conference champions with automatic bids, more than the ${fieldSize(nc)}-team field.`);
  const canRebuild = !s.games.some(g => g.type === 'regular' && isFinal(g) && !g.filler);
  const missingHE = s.games.filter(g => g.final && g.source === 'manual' && s.teams[g.home] && s.teams[g.away] && !g.homeH && !g.awayH && !g.homeE && !g.awayE && (g.homeR + g.awayR) > 0).length;
  app.innerHTML = `<div class="section-head"><h1>Settings</h1></div>
    <div class="grid">
      <div class="card stack"><h2>League</h2>
        <label class="field">League name <input type="text" id="s-name" value="${esc(L.name)}"></label>
        <label class="field">${seasonLabel(s.year)} championship name <input type="text" id="s-mcws" value="${esc(st.mcwsName)}"></label>
        <div class="row"><label class="field" style="flex:1;min-width:160px">Championship game stadium <input type="text" id="s-venue" value="${esc(st.mcwsVenue || mcwsVenue(s).stadium)}"></label>
          <label class="field" style="flex:1;min-width:140px">City <input type="text" id="s-city" value="${esc(st.mcwsCity ?? 'Kansas City, Mo.')}"></label></div>
        <label class="field">Poll size <select id="s-poll">${POLL_SIZES.map(n => `<option value="${n}" ${pollSizeOf(cur) === n ? 'selected' : ''}>Top ${n}</option>`).join('')}</select></label>
        <p class="small muted" style="margin-top:-6px">Polls released from now on rank this many teams. Polls already out keep their size; regenerate one on the Rankings page to resize it.</p>
        <label class="field">Ratings between seasons <select id="s-dev">${Object.entries({ none: 'Stay the same', small: 'Small changes', normal: 'Normal changes', big: 'Big changes' }).map(([k, l]) => `<option value="${k}" ${st.development === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <p class="small muted">Each new season moves every rating a little toward 70 with some random growth, and you can edit any rating in the offseason.</p>
      </div>
      <div class="card stack"><h2>Simulation (${seasonLabel(s.year)})</h2>
        <label class="field">Upsets in simulated games <select id="s-vol">${[[0.8, 'Fewer'], [1, 'Realistic'], [1.3, 'More'], [1.8, 'Chaos']].map(([v, l]) => `<option value="${v}" ${Number(st.volatility) === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="field">Ratings move with results during the season <select id="s-form">${[['none', 'No — ratings stay put'], ['small', 'A little'], ['normal', 'Normal'], ['big', 'A lot']].map(([v, l]) => `<option value="${v}" ${(st.form || 'normal') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <p class="small muted">Games are four quarters, played possession by possession from the teams' ratings. A game tied after four quarters goes to college overtime (a possession each from the 25; two-point tries from the second overtime, alternating two-point plays from the third) until one team leads, so there are no ties.</p>
        <button class="btn" id="s-backfill" ${missingHE ? '' : 'disabled'}>Estimate missing yards${missingHE ? ` (${missingHE} game${missingHE > 1 ? 's' : ''})` : ''}</button>
        <p class="small muted" style="margin-top:-6px">Scores you enter by hand get total yards and turnovers estimated from the score when those boxes are left blank. This fills in ${seasonLabel(s.year)} games entered earlier with no yards for either team.</p>
      </div>
      <div class="card stack"><h2>Season</h2>
        ${(() => { const open = !['regionals', 'supers', 'mcws', 'complete'].includes(s.phase); return `<label class="field">Selection index <select id="s-index" ${open ? '' : 'disabled'}>${[['bcs', 'BCS standings (polls and computers)'], ['npi', 'NPI (Power Index)'], ['rpi', 'RPI with the committee tiers'], ['kpi', 'KPI (Kevin Pauga Index)']].map(([v, l]) => `<option value="${v}" ${(st.index || 'bcs') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <p class="small muted" style="margin-top:-6px">${open ? `What the committee proposes the at-large teams and seeds by in ${seasonLabel(s.year)}: the BCS standings (the AAU Poll, the Coaches Poll and six computers, a third each), the NPI or the RPI. You make the final picks either way. Each new season keeps this choice.` : `The ${seasonLabel(s.year)} field was picked by the ${indexName(s)}.`}</p>`; })()}
        ${isCurrent ? `<a class="btn ${s.phase === 'complete' ? 'primary' : 'disabled'}" href="#/offseason">Go to the ${seasonLabel(s.year + 1)} offseason</a>
          <p class="small muted">${s.phase === 'complete' ? 'Add teams and conferences, realign, update coaches, then start the new season. The final poll seeds the new preseason poll.' : 'Opens once the national champion is crowned.'}</p>` : `<p class="muted">You're viewing a past season. Switch to ${seasonLabel(L.currentYear)} at the top to start a new one.</p>`}
        <button class="btn" id="s-rebuild" ${canRebuild ? '' : 'disabled'}>Rebuild ${seasonLabel(s.year)} schedule</button>
        <p class="small muted">${canRebuild ? 'Makes a new regular-season schedule from the current teams and conferences. Use it after moving teams between conferences before the first game.' : 'Locked: regular-season games have been played.'}</p>
        <button class="btn" id="s-align" ${isCurrent && canApplyAlignment(L) ? '' : 'disabled'}>Use the commissioner's conferences</button>
        <p class="small muted">${isCurrent && canApplyAlignment(L) ? `Puts every team in its starting conference from the AAU Dynasty alignment (${Object.keys(conferencesFor(sideOf(L))).join(', ')}) and rebuilds the schedule.` : 'Only before the first game of the season.'}</p>
      </div>
      <div class="card stack"><h2>Schedule format</h2>
        <label class="field">Regular-season weeks <input type="number" id="s-weeks" min="8" max="16" value="${cs.regWeeks ?? DEFAULT_REG_WEEKS}"></label>
        <label class="field">Conference games per team <input type="number" id="s-cm" min="2" max="12" value="${cs.confMatches ?? DEFAULT_CONF_MATCHES}"></label>
        <label class="field">Regular-season games per team <input type="number" id="s-max" min="10" max="22" value="${cs.maxMatches ?? DEFAULT_MAX_MATCHES}"></label>
        <p class="small">About <b>${gamesEstimate(cs, cur)}</b> games per team.</p>
        <p class="small muted">Used for every new schedule: the next season, or "Rebuild schedule" before any games are played. ${seasonLabel(cur.year)} runs ${regWeeksOf(cur)} Saturdays from the one before Labor Day. Conference play takes weeks 4 on: the number of conference games above, half at home (everyone once in a conference too small for that many), opponents drawn each year so a team misses different ones. Non-conference games, mostly in the first three weeks, go against nearby teams of a similar level from other conferences (a much stronger team hosts), up to the season's games.</p>
      </div>
      <div class="card stack ncaa-card"><h2>AAU National Tournament</h2>
        <label class="field">Field <select id="n-size">${FOOTBALL_FIELDS.map(([per, l]) => `<option value="${per}" ${nc.perRegional === per && nc.regionals === 4 ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="field">Weeks from the semifinals to the championship game <select id="n-gap">${[1, 2, 3, 4].map(v => `<option value="${v}" ${(cs.finalGap ?? 3) === v ? 'selected' : ''}>${v} week${v > 1 ? 's' : ''}</option>`).join('')}</select></label>
        <div class="kpis kpis-sm" style="margin:0"><div class="kpi"><div class="v">${fieldSize(nc)}</div><div class="l">Qualifiers</div></div><div class="kpi"><div class="v">${aqConferences(cur).length}</div><div class="l">Automatic bids</div></div><div class="kpi"><div class="v">${Math.max(0, fieldSize(nc) - aqConferences(cur).length)}</div><div class="l">At-large</div></div></div>
        <p class="small">${formatSummary(nc)}</p>
        ${probs.length ? `<div class="hint warn">${probs.map(esc).join('<br>')}</div>` : ''}
        <div class="row"><button class="btn primary" id="n-save" ${probs.length || !ncDirty ? 'disabled' : ''}>Save tournament format</button>${ncDirty ? '<button class="btn" id="n-cancel">Undo changes</button>' : ''}</div>
        <p class="small muted">${cur.post?.cfg ? `The ${seasonLabel(cur.year)} field is already announced, so a new format starts in ${seasonLabel(cur.year + 1)}.` : `Applies to the ${seasonLabel(cur.year)} tournament and every season after.`} Each conference with ${aqMinOf(cur)} or more teams gives its regular-season champion an automatic bid; the committee proposes the rest in BCS order, and you pick the at-large teams and set the seeds.</p>
      </div>
      <div class="card stack"><h2>Rivalries</h2>
        <p class="small muted">Played every year. Between conferences they're booked before any other non-conference game, the host swapping each year; inside a conference too big to play everyone, they stay on the conference schedule. Used for every new schedule.</p>
        <div class="rv-list">${rivalriesOf(cur).map(([a, b], i) => `<div class="row" style="justify-content:space-between;border-bottom:1px solid var(--line, #e3e7ee);padding:4px 0"><span>${esc(a)} – ${esc(b)} <span class="muted small">${cur.teams[a] && cur.teams[b] ? (cur.teams[a].conference === cur.teams[b].conference ? 'conference' : 'non-conference') : 'not both in the league'}</span></span><button class="btn sm ghost" data-rv="${i}" title="Remove">✕</button></div>`).join('') || '<p class="muted small">None.</p>'}</div>
        <div class="row"><select id="rv-a" aria-label="First team">${teamOptions(null, { list: Object.keys(cur.teams).sort() })}</select><select id="rv-b" aria-label="Second team">${teamOptions(null, { list: Object.keys(cur.teams).sort() })}</select><button class="btn" id="rv-add">Add</button></div>
        <button class="btn sm ghost" id="rv-reset" style="align-self:flex-start">Back to the default list</button>
      </div>
      <div class="card stack"><h2>Backups</h2>
        <p class="small muted">The dynasty is saved in this browser. Download a backup to keep a copy or move it to another device.</p>
        <div class="row"><button class="btn" id="s-export">Download backup</button><label class="btn">Restore backup <input type="file" id="s-import" accept="application/json,.json" hidden></label></div>
        <label class="btn">Logos from an AAU Dynasty backup <input type="file" id="s-aaulogos" accept="application/json,.json" hidden></label>
        <p class="small muted">Uses every school and conference logo set in your AAU Dynasty (links or uploaded images) for the matching teams and conferences here, replacing their current logos.</p>
        <button class="btn danger" id="s-reset">Start over with a new league</button>
      </div>
    </div>`;
  $$('[data-rv]').forEach(b => (b.onclick = () => { const l = [...rivalriesOf(cur)]; l.splice(+b.dataset.rv, 1); cs.rivalries = l; changed({ progress: false }); }));
  $('#rv-add').onclick = () => {
    const a = $('#rv-a').value, b = $('#rv-b').value;
    if (!a || !b || a === b) return toast('Pick two different teams.', true);
    const l = rivalriesOf(cur);
    if (l.some(([x, y]) => (x === a && y === b) || (x === b && y === a))) return toast('That rivalry is already on the list.', true);
    cs.rivalries = [...l, [a, b]]; changed({ progress: false }); toast(`${a} – ${b} added. It's played every year from the next schedule on.`);
  };
  $('#rv-reset').onclick = () => { delete cs.rivalries; changed({ progress: false }); toast('Rivalries reset to the default list.'); };
  $('#s-poll').onchange = e => { cs.pollSize = +e.target.value; changed({ progress: false }); toast(`Polls from now on will be a Top ${cs.pollSize}.`); };
  $('#s-weeks').onchange = e => { cs.regWeeks = Math.max(8, Math.min(16, Math.round(Number(e.target.value) || DEFAULT_REG_WEEKS))); changed({ progress: false }); toast(`New schedules will run ${cs.regWeeks} weeks.`); };
  $('#s-cm').onchange = e => { cs.confMatches = Math.max(2, Math.min(12, Math.round(+e.target.value || DEFAULT_CONF_MATCHES))); changed({ progress: false }); };
  $('#s-max').onchange = e => { cs.maxMatches = Math.max(10, Math.min(22, Math.round(+e.target.value || DEFAULT_MAX_MATCHES))); changed({ progress: false }); };
  $('#n-size').onchange = e => { const d = draft(); Object.assign(d, { ...DEFAULT_NCAA, regionals: 4, perRegional: +e.target.value, wsSize: 4 }); renderSettings(); };
  $('#n-gap').onchange = e => { cs.finalGap = +e.target.value; changed({ progress: false }); toast(`The championship game will be ${cs.finalGap} week${cs.finalGap > 1 ? 's' : ''} after the semifinals.`); };
  if ($('#n-home')) $('#n-home').onchange = e => { const d = draft(), v = e.target.value; d.homeSites = v !== '0'; d.homeWeeks = v === '2' || v === '3' ? 2 : 1; d.campusRounds = v === '3' ? 1 : 0; renderSettings(); };
  const draft = () => (ui.ncaaDraft ||= { ...nc });
  if ($('#n-mode')) $('#n-mode').onchange = e => { const d = draft(); if (e.target.value === 'none') { d.regionals = 0; if (!(d.wsSize >= 2 && d.wsSize <= 8)) d.wsSize = 6; } else { d.wsSize = [4, 8].includes(d.wsSize) ? d.wsSize : 4; d.regionals = d.wsSize; d.perRegional ||= 8; } renderSettings(); };
  if ($('#n-ws')) $('#n-ws').onchange = e => { const d = draft(); d.wsSize = +e.target.value; if (d.regionals && d.regionals !== d.wsSize && d.regionals !== d.wsSize * 2) d.regionals = d.wsSize === 8 ? 8 : 4; renderSettings(); };
  if ($('#n-reg')) $('#n-reg').onchange = e => { draft().regionals = +e.target.value; renderSettings(); };
  if ($('#n-per')) $('#n-per').onchange = e => { draft().perRegional = +e.target.value; renderSettings(); };
  if ($('#n-cancel')) $('#n-cancel').onclick = () => { ui.ncaaDraft = null; renderSettings(); };
  $('#n-save').onclick = () => {
    cs.ncaa = { regionals: nc.regionals, perRegional: nc.perRegional, wsSize: nc.wsSize, homeSites: true, homeWeeks: 1, campusRounds: 0, weekly: true };
    ui.ncaaDraft = null;
    if (cur.phase === 'selection') proposeField(cur); // resize the proposed field to the new format
    changed();
    toast(cur.post?.cfg ? `Saved. The new format starts in ${seasonLabel(cur.year + 1)}.` : `Saved. The ${seasonLabel(cur.year)} tournament will use ${fieldSize(cs.ncaa)} qualifiers.`);
  };
  $('#s-name').onchange = e => { L.name = e.target.value.trim() || L.name; changed({ progress: false }); };
  $('#s-venue').onchange = e => { st.mcwsVenue = e.target.value.trim() || mcwsVenue(s).stadium; changed({ progress: false }); };
  $('#s-city').onchange = e => { st.mcwsCity = e.target.value.trim(); changed({ progress: false }); };
  $('#s-mcws').onchange = e => { st.mcwsName = e.target.value.trim() || 'AAU Championship'; changed({ progress: false }); };
  $('#s-dev').onchange = e => { st.development = e.target.value; persist(); };
  $('#s-index').onchange = e => { st.index = e.target.value; if (st.index === 'npi' && !st.npi) st.npi = defaultSettings(sideOf(ctx.league)).npi; if (s.phase === 'selection') proposeField(s); changed(); toast(`${seasonLabel(s.year)} now uses the ${indexName(s)}.`); };
  $('#s-vol').onchange = e => { st.volatility = Number(e.target.value); persist(); };
  $('#s-backfill').onclick = () => {
    if (!confirm(`Estimate yards and turnovers for ${missingHE} hand-entered ${seasonLabel(s.year)} game${missingHE > 1 ? 's' : ''} that show none?`)) return;
    const k = backfillHitsErrors(s); changed({ progress: false }); toast(`Yards and turnovers estimated for ${k} game${k === 1 ? '' : 's'}.`);
  };
  $('#s-form').onchange = e => { st.form = e.target.value; changed(); };
  $('#s-rebuild').onclick = () => {
    if (!confirm(`Replace the ${seasonLabel(s.year)} regular-season schedule with a new one?`)) return;
    try { rebuildSchedule(s, L.seasons[s.year - 1] || null); } catch (e) { return toast(e.message, true); }
    changed(); toast('New schedule built.');
  };
  if ($('#s-align')) $('#s-align').onclick = () => {
    if (!confirm(`Put every team in the commissioner's eight conferences and rebuild the ${seasonLabel(s.year)} schedule?`)) return;
    try { applyAlignment(L); } catch (e) { return toast(e.message, true); }
    changed(); toast('Conferences set and a new schedule built.');
  };
  $('#s-export').onclick = () => exportLeague(L);
  $('#s-aaulogos').onchange = async e => {
    try {
      const found = readAauLogos(JSON.parse(await e.target.files[0].text()));
      const n = Object.keys(found.schools).length + Object.keys(found.conferences).length;
      if (!n) throw new Error('That AAU Dynasty backup has no logos set.');
      const got = applyAauLogos(L, found);
      if (!got.teams.length && !got.conferences.length) throw new Error('None of its logos match a team or conference here.');
      changed({ progress: false });
      toast(`Logos from the AAU Dynasty: ${got.teams.length} team${got.teams.length === 1 ? '' : 's'}${got.conferences.length ? ` and ${got.conferences.length} conference${got.conferences.length === 1 ? '' : 's'}` : ''}.`);
    } catch (err) { toast(err.message, true); }
    e.target.value = '';
  };
  $('#s-import').onchange = async e => {
    try {
      const data = JSON.parse(await e.target.files[0].text());
      if (!data.seasons || !data.conferences) throw new Error('That file is not an AAU Football dynasty backup.');
      const mine = L.side === 'men' ? 'men' : 'women', theirs = data.side === 'men' ? 'men' : 'women';
      if (mine !== theirs) throw new Error(`That's a ${theirs === 'men' ? "men's" : "women's"} backup. Switch to ${theirs === 'men' ? "Men's" : "Women's"} at the top first, then restore it.`);
      if (!confirm('Replace the current dynasty with this backup?')) return;
      data.viewYear = data.currentYear;
      migrateLeague(data);
      ctx.league = data; await flushSave(); location.hash = '#/home'; ctx.render(); toast('Backup restored.');
    } catch (err) { toast(err.message, true); }
  };
  $('#s-reset').onclick = async () => {
    if (!confirm(`Delete this ${L.side === 'men' ? "men's" : "women's"} dynasty and start over from 2030? The ${L.side === 'men' ? "women's" : "men's"} dynasty isn't touched. Download a backup first if you want to keep this one.`)) return;
    const side = L.side === 'men' ? 'men' : 'women';
    await clearLeague(side);
    ctx.league = newLeague({ side }); ctx.league.viewYear = ctx.league.currentYear;
    await flushSave(); location.hash = '#/home'; ctx.render(); toast('New league created.');
  };
}
