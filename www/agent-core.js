/* HealthVault assistant engine.
   Runs in the browser (window.HVAgent) and in node (module.exports) so the same
   conversation logic serves the offline demo and the server's no-key fallback.

   It is a real multi-turn state machine with tool steps, not a keyword reply:
   it keeps a slot state across turns (screening a symptom, naming a medicine,
   picking a doctor), calls the record and the medicine checker, and only then
   answers. When a model key is installed the server replaces this engine with
   the model, and this file is the fallback. */
(function (global) {
  'use strict';

  /* ---------------------------------------------------------------- helpers */
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function hasTag(KB, k, x) {
    const d = KB.drugs[k];
    return k === x || (d && d.tags && d.tags.indexOf(x) >= 0);
  }

  function findDrugs(KB, text) {
    const t = ' ' + String(text).toLowerCase().replace(/[^a-z0-9\- ]/g, ' ') + ' ';
    const out = [];
    for (const k in KB.drugs) {
      let best = 0;
      for (const a of KB.drugs[k].alias) {
        if (t.indexOf(' ' + a + ' ') >= 0 || (a.length > 5 && t.indexOf(a) >= 0)) best = Math.max(best, a.length);
      }
      if (best) out.push([k, best]);
    }
    let keys = out.sort((a, b) => b[1] - a[1]).map(x => x[0]);
    if (keys.indexOf('amoxicillin-clavulanate') >= 0) keys = keys.filter(k => k !== 'amoxicillin');
    return keys;
  }

  function pairCheck(KB, a, b) {
    const res = [];
    for (const r of (KB.inter || [])) {
      if (a === b && r.a === 'nsaid' && r.b === 'nsaid') continue;
      if ((hasTag(KB, a, r.a) && hasTag(KB, b, r.b)) || (hasTag(KB, b, r.a) && hasTag(KB, a, r.b))) {
        res.push({ a: a, b: b, sev: r.sev, t: r.t });
      }
    }
    return res;
  }

  /* full safety check of one drug against a patient record */
  function checkMed(KB, record, key) {
    const d = KB.drugs[key];
    const rep = { key: key, label: d.label, inter: [], allergy: [], disease: [], food: (d.food || []).slice(), tips: (d.tips || []).slice() };
    const seen = {};
    const meds = (record.meds || []).filter(m => m.key);
    meds.forEach(m => {
      if (m.key === key) {
        rep.inter.push({ sev: 'Moderate', t: 'You already have ' + d.label + ' in your list. Check you are not doubling the dose.' });
        return;
      }
      pairCheck(KB, key, m.key).forEach(x => {
        if (seen[x.t]) return; seen[x.t] = 1;
        rep.inter.push({ sev: x.sev, t: KB.drugs[m.key].label + ' + ' + d.label + ': ' + x.t });
      });
    });
    (record.allergies || []).forEach(al => {
      ((KB.allergyMap || {})[al] || []).forEach(tag => {
        if (hasTag(KB, key, tag)) rep.allergy.push('You listed an allergy to ' + al + '. ' + d.label + ' belongs to that group. Do not take it.');
      });
    });
    (record.conditions || []).forEach(c => {
      if (d.disease && d.disease[c]) rep.disease.push(c + ': ' + d.disease[c]);
      else if (hasTag(KB, key, 'nsaid') && ['hypertension', 'kidney', 'heart', 'ulcer', 'asthma'].indexOf(c) >= 0) rep.disease.push(c + ': NSAIDs are best avoided.');
    });
    rep.inter.sort((a, b) => ['Major', 'Moderate', 'Minor'].indexOf(a.sev) - ['Major', 'Moderate', 'Minor'].indexOf(b.sev));
    return rep;
  }

  function medsText(record) {
    const ms = (record.meds || []);
    if (!ms.length) return 'no medicines on file';
    return ms.map(m => (KB_label(m)) + (m.freq ? ' ' + m.freq : '')).join(', ');
  }
  function KB_label(m) { return m.label || m.name || m.key; }

  /* ---------------------------------------------------------------- replies */
  const URGENT =
    '<b>This may be urgent.</b> Do not wait for advice from an app. Call 123 or go to the nearest ' +
    'emergency department now. <br><span class="muted">If you are with someone, tell them you opened the SOS screen.</span>';

  function stepsHtml(steps) {
    return (steps || []).map(s => '<span class="tool">&#8250; ' + esc(s.tool) + (s.args ? '(' + esc(s.args) + ')' : '') + '</span>').join('');
  }

  function box(sev, text) { return '<div class="box sev-' + (sev || 'Minor') + '">' + text + '</div>'; }

  function medReportHtml(KB, rep, steps) {
    let h = stepsHtml(steps);
    if (rep.allergy.length) h += rep.allergy.map(a => box('Major', '<b>ALLERGY WARNING.</b> ' + esc(a))).join('');
    h += '<b>' + esc(rep.label) + '</b><br>';
    h += rep.inter.length
      ? '<b>Against your other medicines</b>' + rep.inter.map(i => box(i.sev, '<b>' + esc(i.sev) + '.</b> ' + esc(i.t))).join('')
      : box('Minor', 'No interaction with your current medicines in this dataset.');
    if (rep.disease.length) h += '<b>Your conditions</b>' + rep.disease.map(x => box('Moderate', esc(x))).join('');
    if (rep.food.length) h += '<b>Food and drink</b>' + rep.food.map(x => box('', esc(x))).join('');
    if (rep.tips.length) h += '<b>Practical</b>' + rep.tips.map(x => box('', esc(x))).join('');
    return h + '<span class="muted">Small demo dataset, reviewed by no one yet. Ask your pharmacist.</span>';
  }

  function adviceHtml(KB, record, symptomKey, flagged, steps) {
    const S = KB.symptoms[symptomKey];
    if (flagged) {
      return stepsHtml(steps) + '<b>One of the warning signs applies, so home remedies are not enough.</b><br>' +
        'Please see a doctor today. <br><button class="btn sm" style="margin-top:6px" onclick="A.tab(\'docs\')">Find a nearby doctor</button>' +
        ' <button class="btn red sm" onclick="A.sos()">Open SOS</button>';
    }
    const tags = {};
    (record.conditions || []).forEach(c => { tags[c] = 1; });
    (record.meds || []).forEach(m => { if (m.key && KB.drugs[m.key]) KB.drugs[m.key].tags.forEach(t => { tags[t] = 1; }); });
    const ok = [], no = [];
    (S.remedies || []).forEach(r => {
      const bad = (r.avoidIf || []).filter(x => tags[x]);
      if (bad.length) no.push(r.n + ': not for you (' + bad.join(', ') + ')');
      else ok.push(r);
    });
    let h = stepsHtml(steps) + 'Good, none of the urgent signs. Here is what usually helps with a ' + esc(S.name.toLowerCase()) + ':<br>' + (S.self || []).map(x => '&bull; ' + esc(x)).join('<br>');
    h += '<br><b>What you can do now</b>' + (ok.map(r => box('', esc(r.n) + '<br><span class="muted">' + esc(r.note || '') + '</span>')).join('') ||
      box('Moderate', 'Nothing on the standard list fits your record. Please ask a pharmacist.'));
    if (no.length) h += '<b>Skipped for your safety</b>' + no.map(x => box('Moderate', esc(x))).join('');
    if ((record.conditions || []).indexOf('diabetes') >= 0) h += box('', 'You have diabetes: avoid sugary syrups, and check your glucose more often while you are unwell.');
    h += '<span class="muted">If it is not better in 2 to 3 days, or it gets worse, see a doctor.</span>';
    return h;
  }

  /* --------------------------------------------------------------- the engine */
  /* env = {kb, record, doctors, actions:{book(doctorId), addMedicine(obj), sos()}} */
  function respond(input, state, env) {
    const KB = env.kb, record = env.record || {}, text = String(input || '').trim();
    const t = text.toLowerCase();
    const st = state || { step: 'idle' };
    const steps = [];
    const next = { step: 'idle' };
    const reply = html => ({ html: html, text: html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(), state: next, steps: steps });

    /* 1. red flags anywhere, always first */
    if ((KB.redFlagText || []).some(k => t.indexOf(k) >= 0)) {
      steps.push({ tool: 'triage', args: 'red-flag words' });
      return reply(stepsHtml(steps) + URGENT);
    }

    /* 2. answer to a pending symptom screening */
    if (st.step === 'screen' && st.symptom) {
      steps.push({ tool: 'read_patient_record' }, { tool: 'filter_advice', args: st.symptom });
      const none = /^(no|none|nope|nothing|no,? none|none of (them|these))/.test(t) || t === '0';
      const S = KB.symptoms[st.symptom] || { flags: [] };
      const hit = (S.flags || []).some((f, i) => {
        const words = f.toLowerCase().replace(/[^a-z ]/g, ' ').split(' ').filter(w => w.length > 4);
        return words.length && words.filter(w => t.indexOf(w) >= 0).length >= Math.min(2, words.length);
      });
      if (!none && !hit && /yes/.test(t) && (S.flags || []).length) {
        return reply(stepsHtml(steps) + 'Which of these applies? Reply with the number, or "none".<br>' +
          S.flags.map((f, i) => '<b>' + (i + 1) + '.</b> ' + esc(f)).join('<br>'));
      }
      /* An answer that is neither "none" nor a clear match must not be read as
         "no warning signs". Ask once more in plain words; if it is still unclear,
         treat it as urgent rather than give home advice. */
      if (!none && !hit) {
        if (st.asked) {
          steps.push({ tool: 'triage', args: 'unclear screening answer' });
          return reply(stepsHtml(steps) + 'I am sorry, I still cannot tell from that, and I would rather be safe than guess. Please call 123 or go to the nearest emergency department now, or ask a pharmacist to check you today.<br><button class="btn red sm" onclick="A.sos()">Open SOS</button>');
        }
        next.step = 'screen'; next.symptom = st.symptom; next.asked = true;
        return reply(stepsHtml(steps) + 'Sorry, I want to be sure I understand. Do any of these apply to you?<br>' +
          S.flags.map((f, i) => '<b>' + (i + 1) + '.</b> ' + esc(f)).join('<br>') + '<br>Just say the numbers, or reply "none".');
      }
      return reply(adviceHtml(KB, record, st.symptom, hit && !none, steps));
    }

    /* 3. pending "add a medicine" flows */
    if (st.step === 'await_med_name') {
      const keys = findDrugs(KB, text);
      if (!keys.length) return reply('I do not have that medicine in my list. Try the brand or generic name, for example "Augmentin" or "paracetamol".');
      const rep = checkMed(KB, record, keys[0]);
      next.step = 'confirm_med'; next.key = keys[0];
      steps.push({ tool: 'check_drug_interactions', args: keys[0] });
      return reply(medReportHtml(KB, rep, steps) + '<b>Add it to your list?</b> Reply "yes" and I will ask how often you take it.');
    }
    if (st.step === 'confirm_med' && st.key) {
      if (/^(yes|yeah|ok|add|please add)/.test(t)) {
        next.step = 'await_med_freq'; next.key = st.key;
        return reply('How often do you take ' + esc(KB.drugs[st.key].label) + '? For example "every 12 hours" or "once a day".');
      }
      return reply('Not added. Ask me about another medicine, or tell me a symptom.');
    }
    if (st.step === 'await_med_freq' && st.key) {
      const m = t.match(/(\d+)\s*(?:hours|hrs|h)/);
      const hours = m ? parseInt(m[1], 10) : (/once a day|daily|every day/.test(t) ? 24 : (/twice a day/.test(t) ? 12 : 0));
      if (!hours) return reply('Tell me the interval in hours, for example "every 8 hours".');
      const key = st.key;
      const res = env.actions && env.actions.addMedicine
        ? env.actions.addMedicine({ key: key, label: KB.drugs[key].label, hours: hours })
        : { ok: false, why: 'no store in this context' };
      steps.push({ tool: 'add_medicine', args: KB.drugs[key].label + ' every ' + hours + 'h' });
      return reply(stepsHtml(steps) + (res.ok
        ? 'Done. ' + esc(KB.drugs[key].label) + ' is in your list now, every ' + hours + ' hours. It is marked as added by you, and your doctor sees who added it.'
        : 'I could not save it: ' + esc(res.why || 'unknown reason') + '.'));
    }

    /* 4. booking flow */
    if (st.step === 'pick_doctor') {
      const docs = env.doctors || [];
      let pick = null;
      const num = t.match(/\b(\d)\b/);
      if (num) pick = docs[parseInt(num[1], 10) - 1];
      if (!pick) pick = docs.find(d => t.indexOf(d.name.toLowerCase().replace('dr. ', '')) >= 0 || t.indexOf(d.name.toLowerCase()) >= 0);
      if (!pick) return reply('Which doctor? Reply with the number from the list.');
      const res = env.actions && env.actions.book ? env.actions.book(pick.id) : { ok: false, why: 'no store in this context' };
      steps.push({ tool: 'book_appointment', args: pick.name });
      return reply(stepsHtml(steps) + (res.ok
        ? 'Done, you are booked. ' + esc(pick.name) + ' (' + esc(pick.specialty) + '), ' + esc(pick.city) + '. Reservation fee ' + esc(String(pick.fee)) + ' EGP, shown on your visits. The clinic confirms the time.'
        : 'I could not book: ' + esc(res.why || 'unknown reason') + '.'));
    }

    /* 5. explicit intents */
    if (/^(hi|hello|hey|salam|good (morning|evening))\b/.test(t)) {
      return reply('Hi ' + esc((record.name || '').split(' ')[0]) + '. I have your record in front of me, so I can answer with your own medicines and conditions in mind. What is going on today?');
    }
    if (/(check|review|any).*(my )?(medicines|medications|meds)|interaction.*my/.test(t)) {
      steps.push({ tool: 'read_patient_record' }, { tool: 'check_drug_interactions', args: 'all active medicines' });
      const ms = (record.meds || []).filter(m => m.key);
      const out = [];
      for (let i = 0; i < ms.length; i++) for (let j = i + 1; j < ms.length; j++) {
        pairCheck(KB, ms[i].key, ms[j].key).forEach(x => out.push({ sev: x.sev, t: KB.drugs[ms[i].key].label + ' + ' + KB.drugs[ms[j].key].label + ': ' + x.t }));
      }
      if (ms.length < 2) return reply(stepsHtml(steps) + 'You have ' + ms.length + ' medicine(s) in the checker, so there is nothing to compare yet.');
      return reply(stepsHtml(steps) + (out.length
        ? '<b>Found ' + out.length + ' interaction(s) in your list</b>' + out.map(i => box(i.sev, '<b>' + esc(i.sev) + '.</b> ' + esc(i.t))).join('')
        : box('Minor', 'No interactions found between your ' + ms.length + ' active medicines in this dataset.')));
    }
    if (/(my )?(lab|labs|test results|analysis)/.test(t) && (record.labs || []).length) {
      steps.push({ tool: 'read_labs' });
      return reply(stepsHtml(steps) + '<b>Your lab results</b>' + record.labs.map(l =>
        '<div class="box">' + esc(l.name) + ': <b>' + esc(l.value) + '</b> <span class="muted">' + esc(l.date || '') + '</span></div>').join('') +
        '<span class="muted">Trends and targets are for your doctor to interpret.</span>');
    }
    if (/(book|appointment|see a doctor|reserve)/.test(t) && !findDrugs(KB, t).length) {
      const docs = (env.doctors || []).slice(0, 6);
      if (!docs.length) return reply('There are no doctors loaded in this build.');
      next.step = 'pick_doctor';
      steps.push({ tool: 'list_doctors' });
      return reply(stepsHtml(steps) + '<b>Which doctor?</b> Reply with a number.<br>' + docs.map((d, i) =>
        '<div class="box"><b>' + (i + 1) + '. ' + esc(d.name) + '</b> &middot; ' + esc(d.specialty) + '<br><span class="muted">' +
        esc(d.city) + ' &middot; fee ' + esc(String(d.fee)) + ' EGP</span></div>').join(''));
    }
    if (/(add|i take|i bought|start(ed)?).*(medicine|med|tablet|drug)|^add a medicine/.test(t)) {
      const keys = findDrugs(KB, t);
      if (!keys.length) { next.step = 'await_med_name'; return reply('Which medicine? Give me the brand or the generic name.'); }
      const rep = checkMed(KB, record, keys[0]);
      next.step = 'confirm_med'; next.key = keys[0];
      steps.push({ tool: 'check_drug_interactions', args: keys[0] });
      return reply(medReportHtml(KB, rep, steps) + '<b>Add it to your list?</b> Reply "yes" and I will ask how often you take it.');
    }

    /* 6. a medicine named in the question */
    const drugs = findDrugs(KB, t);
    if (drugs.length) {
      const rep = checkMed(KB, record, drugs[0]);
      steps.push({ tool: 'read_patient_record' }, { tool: 'lookup_medicine', args: drugs[0] }, { tool: 'check_drug_interactions', args: 'active medicines' });
      return reply(medReportHtml(KB, rep, steps));
    }

    /* 7. a symptom */
    for (const s in (KB.symptoms || {})) {
      const S = KB.symptoms[s];
      if ((S.kw || []).some(k => t.indexOf(k) >= 0)) {
        next.step = 'screen'; next.symptom = s;
        steps.push({ tool: 'read_patient_record' }, { tool: 'symptom_guideline', args: s });
        return reply(stepsHtml(steps) + 'Okay, ' + esc(S.name.toLowerCase()) + '. Before I suggest anything, do any of these apply?<br>' +
          S.flags.map((f, i) => '<b>' + (i + 1) + '.</b> ' + esc(f)).join('<br>') +
          '<br><br>Reply with the numbers that apply, or "none".');
      }
    }

    /* 8. nothing recognised */
    return reply('I can do four things in this build: check a medicine against your record ("can I take ibuprofen?"), ' +
      'review your whole list ("check my medicines"), screen a mild symptom ("I have a headache"), or book a doctor ("book a doctor").');
  }

  const API = { respond: respond, checkMed: checkMed, findDrugs: findDrugs, pairCheck: pairCheck, initial: () => ({ step: 'idle' }) };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else global.HVAgent = API;
})(typeof window !== 'undefined' ? window : globalThis);
