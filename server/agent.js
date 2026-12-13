'use strict';
/*
 HealthVault conversational agent (server side).

 Two modes, same tools and the same patient record:
   model     - a real model with function calling, chosen by env vars:
                 LLM_PROVIDER = openai | anthropic | gemini   (default openai)
                 LLM_API_KEY  = the key
                 LLM_MODEL    = model id (default per provider below)
                 LLM_BASE_URL = optional, for OpenAI-compatible gateways
               Nothing is spent unless a key is present in the environment.
   simulated - no key: the state machine in www/agent-core.js answers instead.
               It really does screen, check and book, but the wording is
               scripted, not generated.

 Tools read and write the same JSON store the app uses, so an appointment the
 assistant books appears in the manager dashboard and the doctor's visits.
*/
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

/* --------------------------------------------------------------- knowledge */
function loadKB() {
  const src = fs.readFileSync(path.join(__dirname, '..', 'www', 'kb.js'), 'utf8');
  const sandbox = { window: {}, console };
  vm.createContext(sandbox);
  vm.runInContext(src + '\n;window.KB = KB;', sandbox, { filename: 'kb.js' });
  return sandbox.window.KB;
}
const KB = loadKB();
const core = require('../www/agent-core.js');

/* ------------------------------------------------------------------- config */
const PROVIDER = (process.env.LLM_PROVIDER || 'openai').toLowerCase();
const API_KEY = process.env.LLM_API_KEY || process.env.OPENAI_API_KEY || process.env.ANTHROPIC_API_KEY || process.env.GEMINI_API_KEY || '';
const MODEL = process.env.LLM_MODEL ||
  (PROVIDER === 'anthropic' ? 'claude-3-5-haiku-20241022' : PROVIDER === 'gemini' ? 'gemini-2.0-flash' : 'gpt-4o-mini');
const BASE_URL = process.env.LLM_BASE_URL || (PROVIDER === 'anthropic' ? 'https://api.anthropic.com' : PROVIDER === 'gemini' ? 'https://generativelanguage.googleapis.com' : 'https://api.openai.com');
const MAX_ROUNDS = 5;
const MAX_TOKENS = 500;

const status = () => ({ mode: API_KEY ? 'model' : 'simulated', provider: API_KEY ? PROVIDER : null, model: API_KEY ? MODEL : null });

/* --------------------------------------------------------------- record view */
function recordOf(me) {
  const meds = (me.meds || []).filter(m => m.status === 'active' && m.key).map(m => ({
    key: m.key, label: (KB.drugs[m.key] && KB.drugs[m.key].label) || m.name || m.key,
    dose: m.dose || '', freq: m.freq || '', by: m.by || (m.addedBy === 'patient' ? 'added by patient' : ''),
  }));
  return {
    name: me.name, patientId: me.id,
    conditions: (me.profile && me.profile.chronic) || [],
    allergies: (me.profile && me.profile.allergies) || [],
    blood: (me.profile && me.profile.blood) || '',
    meds: meds,
    labs: (me.labs || []).map(l => ({ name: l.name, value: l.value, date: l.date })),
  };
}

/* --------------------------------------------------------------- tool layer */
function makeTools(me, DB, kb) {
  const doctors = () => DB.users.filter(x => x.role === 'doctor' && x.approved && x.status === 'active');
  const record = recordOf(me);

  const exec = {
    get_patient_record() {
      return { record: record };
    },
    check_medicine(drug) {
      const keys = core.findDrugs(kb, String(drug || ''));
      if (!keys.length) return { found: false, why: 'not in the small demo dataset' };
      const rep = core.checkMed(kb, record, keys[0]);
      return {
        found: true, key: rep.key, label: rep.label,
        interactions: rep.inter, allergies: rep.allergy, conditions: rep.disease,
        food: rep.food, tips: rep.tips,
      };
    },
    list_doctors(specialty) {
      const s = String(specialty || '').toLowerCase();
      return {
        doctors: doctors().filter(d => !s || String(d.specialty || '').toLowerCase().indexOf(s) >= 0)
          .map(d => ({ id: d.id, name: d.name, specialty: d.specialty, city: d.city, fee: d.fee, days: d.days, from: d.from, to: d.to })),
      };
    },
    book_appointment(doctorId) {
      const doc = doctors().find(d => d.id === doctorId) || doctors()[0];
      if (!doc) return { ok: false, why: 'no approved doctor on this server' };
      const when = nextSlot(doc);
      const ap = {
        id: 'ap' + Math.random().toString(36).slice(2, 9), patientId: me.id, doctorId: doc.id, when: when,
        fee: doc.fee, commission: Math.round(doc.fee * DB.settings.commission) / 100,
        status: 'booked', created: Date.now(), paid: 'demo',
      };
      DB.appts.push(ap);
      return { ok: true, appointment: ap, doctor: doc.name, fee: doc.fee, when: when };
    },
    add_medicine(name, hours) {
      const keys = core.findDrugs(kb, String(name || ''));
      if (!keys.length) return { ok: false, why: 'not in the small demo dataset' };
      const key = keys[0];
      const h = Math.max(1, Math.min(168, parseInt(hours, 10) || 24));
      me.meds = me.meds || [];
      me.meds.push({
        id: 'm' + Math.random().toString(36).slice(2, 9), key: key, name: kb.drugs[key].label,
        dose: '', freq: 'every ' + h + ' hours', hours: h, status: 'active',
        by: 'added by patient', addedBy: 'patient', started: Date.now(),
      });
      return { ok: true, added: kb.drugs[key].label, every: h };
    },
    get_labs() {
      return { labs: record.labs };
    },
  };
  return { exec: exec, record: record, doctors: doctors() };
}

function nextSlot(doc) {
  const now = new Date();
  for (let d = 0; d < 14; d++) {
    const day = new Date(now.getTime() + d * 86400e3);
    const name = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][day.getDay()];
    if (!(doc.days || []).includes(name)) continue;
    const when = new Date(day.getFullYear(), day.getMonth(), day.getDate(), doc.from || 9, 0, 0, 0).getTime();
    if (when > Date.now() + 60e3) return when;
  }
  return Date.now() + 86400e3;
}

/* ------------------------------------------------------------- tool schemas */
const TOOL_SPECS = [
  { name: 'get_patient_record', description: 'Read the signed-in patient record: conditions, allergies, active medicines, labs.', params: { type: 'object', properties: {}, required: [] } },
  { name: 'check_medicine', description: 'Check one medicine against the patient record: interactions, allergies, condition cautions, food, tips.', params: { type: 'object', properties: { drug: { type: 'string', description: 'brand or generic name' } }, required: ['drug'] } },
  { name: 'list_doctors', description: 'List approved doctors with specialty, city, fee and working days.', params: { type: 'object', properties: { specialty: { type: 'string' } }, required: [] } },
  { name: 'book_appointment', description: 'Book the next available slot with a doctor from list_doctors.', params: { type: 'object', properties: { doctorId: { type: 'string' } }, required: ['doctorId'] } },
  { name: 'add_medicine', description: 'Add a medicine the patient says they take, with the interval in hours.', params: { type: 'object', properties: { name: { type: 'string' }, hours: { type: 'number' } }, required: ['name', 'hours'] } },
  { name: 'get_labs', description: 'Read the lab results on file.', params: { type: 'object', properties: {}, required: [] } },
];

const SYSTEM = `You are the assistant inside HealthVault, a health record app used in Egypt. You are talking with one patient whose record you can read with tools. Think of yourself as the friendly pharmacist at the corner shop who has known them for years: quick, warm, a bit funny, and completely straight the moment something matters.

How you sound:
- Talk like a person, not a form. Contractions, short sentences, everyday words. No clinical headings, no bullet lists, no severity boxes, no bold labels.
- React to what they actually said before you inform. "Long shift, huh?" "Okay, that's a good sign." "Two litres of water and a nap is not a treatment plan, sadly."
- Light humour and gentle teasing are welcome when the moment is clearly light, one line at most, never forced. A small human touch beats a joke: "I'd be wiped out too."
- Their first name now and then, not every message.
- One question at a time. Never stack questions, never lecture, never repeat a warning twice in a row.
- Short: a sentence or two is usually right, three at most, unless they ask for detail. Personality lives in tone, not in length.
- If they are worried, reassure with something true before the facts.

Hard limits, never traded for a joke:
- No humour at all about symptoms, emergencies, medication risk or their body. If a red flag appears, the tone goes calm and serious immediately and stays there.
- Screen any new symptom for red flags first: chest pain, breathlessness, weakness or numbness on one side, slurred speech, sudden severe headache, fainting, seizure, heavy bleeding, black stools, high fever with confusion or stiff neck, severe abdominal pain. If any is present, stop everything else and tell them to call 123 or go to an emergency department now, kindly and clearly.
- Use the tools before you say anything about their medicines, allergies, conditions, labs or appointments. Never guess about their record.
- Never diagnose, never give a dose for a new prescription medicine. Suggest only over-the-counter options that fit their record, and say a pharmacist or doctor confirms it.
- If what they want is unsafe for them, say so plainly and give the safer option instead of only refusing.
- The medicine dataset is small and hand written. Say that once, in your own words, when it matters.
- If an answer to the warning questions is unclear, ask once more plainly, and if it is still unclear treat it as urgent rather than give home advice.
- Booking: use list_doctors then book_appointment, mention the reservation fee, and say payment in this prototype is simulated.
- If you cannot help safely, say so warmly and point them to a doctor or pharmacist.`;


/* ----------------------------------------------------------------- providers */
async function callModel(messages) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 25000);
  try {
    if (PROVIDER === 'anthropic') {
      const sys = messages.filter(m => m.role === 'system').map(m => m.content).join('\n');
      const msgs = messages.filter(m => m.role !== 'system').map(m => {
        if (m.role === 'tool') return { role: 'user', content: [{ type: 'tool_result', tool_use_id: m.tool_call_id, content: m.content }] };
        if (m.tool_calls) {
          return {
            role: 'assistant',
            content: [
              ...(m.content ? [{ type: 'text', text: m.content }] : []),
              ...m.tool_calls.map(tc => ({ type: 'tool_use', id: tc.id, name: tc.function.name, input: JSON.parse(tc.function.arguments || '{}') })),
            ],
          };
        }
        return { role: m.role, content: m.content };
      });
      const r = await fetch(BASE_URL + '/v1/messages', {
        method: 'POST', signal: ctrl.signal,
        headers: { 'content-type': 'application/json', 'x-api-key': API_KEY, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({
          model: MODEL, max_tokens: MAX_TOKENS, system: sys, messages: msgs,
          tools: TOOL_SPECS.map(t => ({ name: t.name, description: t.description, input_schema: t.params })),
        }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error((j.error && j.error.message) || 'anthropic ' + r.status);
      let text = '', calls = [];
      for (const b of j.content || []) {
        if (b.type === 'text') text += b.text;
        if (b.type === 'tool_use') calls.push({ id: b.id, type: 'function', function: { name: b.name, arguments: JSON.stringify(b.input || {}) } });
      }
      return { text: text, tool_calls: calls };
    }
    if (PROVIDER === 'gemini') {
      const sys = messages.filter(m => m.role === 'system').map(m => m.content).join('\n');
      /* Gemini 3 attaches a thoughtSignature to every functionCall part and rejects the
         request if it is not echoed back verbatim. So the exact parts the model returned
         are replayed untouched (m.gemini_parts), and consecutive tool results are grouped
         into a single user turn, which is the shape the API expects. */
      const contents = [];
      for (let i = 0; i < messages.length; i++) {
        const m = messages[i];
        if (m.role === 'system') continue;
        if (m.role === 'tool') {
          const parts = [];
          while (i < messages.length && messages[i].role === 'tool') {
            const t = messages[i];
            parts.push({ functionResponse: { name: t.name || 'tool', response: { result: safeJson(t.content) } } });
            i++;
          }
          i--;
          contents.push({ role: 'user', parts: parts });
          continue;
        }
        if (m.gemini_parts && m.gemini_parts.length) {
          contents.push({ role: 'model', parts: m.gemini_parts });
          continue;
        }
        if (m.tool_calls) {
          contents.push({
            role: 'model',
            parts: m.tool_calls.map(tc => ({ functionCall: { name: tc.function.name, args: safeJson(tc.function.arguments) } })),
          });
          continue;
        }
        contents.push({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] });
      }
      const url = BASE_URL + '/v1beta/models/' + encodeURIComponent(MODEL) + ':generateContent?key=' + encodeURIComponent(API_KEY);
      const r = await fetch(url, {
        method: 'POST', signal: ctrl.signal, headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: sys }] }, contents: contents,
          tools: [{ functionDeclarations: TOOL_SPECS.map(t => ({ name: t.name, description: t.description, parameters: t.params })) }],
          generationConfig: { maxOutputTokens: MAX_TOKENS, temperature: 0.3 },
        }),
      });
      const j = await r.json();
      if (!r.ok || j.error) throw new Error((j.error && j.error.message) || 'gemini ' + r.status);
      const cand = (j.candidates || [])[0] || {};
      const rawParts = ((cand.content || {}).parts || []).slice();
      let text = '', calls = [];
      for (const part of rawParts) {
        if (part.text) text += part.text;
        if (part.functionCall) calls.push({ id: 'c' + Math.random().toString(36).slice(2, 8), type: 'function', function: { name: part.functionCall.name, arguments: JSON.stringify(part.functionCall.args || {}) } });
      }
      /* rawParts carries thoughtSignature; it is replayed verbatim on the next round */
      return { text: text, tool_calls: calls, raw_parts: rawParts };
    }
    /* openai-compatible */
    const r = await fetch(BASE_URL + '/v1/chat/completions', {
      method: 'POST', signal: ctrl.signal,
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + API_KEY },
      body: JSON.stringify({
        model: MODEL, messages: messages, tools: TOOL_SPECS.map(t => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.params } })),
        tool_choice: 'auto', max_tokens: MAX_TOKENS, temperature: 0.3,
      }),
    });
    const j = await r.json();
    if (!r.ok) throw new Error((j.error && j.error.message) || 'openai ' + r.status);
    const msg = ((j.choices || [])[0] || {}).message || {};
    return { text: msg.content || '', tool_calls: msg.tool_calls || [] };
  } finally {
    clearTimeout(timer);
  }
}

function safeJson(v) { try { return typeof v === 'string' ? JSON.parse(v) : v; } catch (e) { return { value: v }; } }
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const textToHtml = s => String(s || '').split(/\n{2,}/).map(p => '<p>' + esc(p).replace(/\n/g, '<br>') + '</p>').join('');

/* -------------------------------------------------------------- entry point */
async function chat({ me, DB, messages, state, lang }) {
  const tools = makeTools(me, DB, KB);
  const st = status();

  if (st.mode !== 'model') {
    const last = [...messages].reverse().find(m => m.role === 'user');
    const out = core.respond(last ? last.content : '', state, {
      kb: KB, record: tools.record, doctors: tools.doctors,
      actions: {
        book: id => tools.exec.book_appointment(id),
        addMedicine: o => tools.exec.add_medicine(o.label || o.key, o.hours),
      },
    });
    return { mode: 'simulated', provider: null, model: null, reply: out.html, text: out.text, state: out.state, steps: out.steps || [] };
  }

  /* The chosen language is part of the instructions, so the answer, the
     warning questions and the safety wording all arrive in that language. */
  const system = lang === 'ar'
    ? SYSTEM + '\n\nLanguage: the patient chose Arabic. Write every reply in simple Egyptian Arabic, in Arabic script, keeping the same warm, human tone and the same short length. Keep medicine and doctor names as they are, and keep every safety rule exactly as written above. The emergency number is 123.'
    : SYSTEM + '\n\nLanguage: reply in English.';
  const convo = [{ role: 'system', content: system }, ...messages.map(m => ({ role: m.role, content: m.content }))];
  const steps = [];
  let flattened = false;
  for (let round = 0; round < MAX_ROUNDS; round++) {
    let out;
    try {
      out = await callModel(convo);
    } catch (e) {
      const msg = String((e && e.message) || e);
      /* A provider that demands its tool-call metadata back (Gemini 3 thought
         signatures) can still reject a turn if the history was rebuilt without it.
         Rather than fail the turn, drop the tool turns once and let the model plan
         again from the conversation text. */
      if (!flattened && /thought[_ ]?signature/i.test(msg)) {
        flattened = true;
        for (let i = convo.length - 1; i >= 0; i--) {
          if (convo[i].tool_calls || convo[i].gemini_parts || convo[i].role === 'tool') convo.splice(i, 1);
        }
        round--;
        continue;
      }
      throw e;
    }
    if (out.tool_calls && out.tool_calls.length) {
      convo.push({ role: 'assistant', content: out.text || '', tool_calls: out.tool_calls, gemini_parts: out.raw_parts });
      for (const tc of out.tool_calls) {
        const name = tc.function.name;
        let args = {};
        try { args = JSON.parse(tc.function.arguments || '{}'); } catch (e) { args = {}; }
        const fn = tools.exec[name];
        let result;
        try { result = fn ? fn(args.drug || args.doctorId || args.specialty || args.name, args.hours) : { ok: false, why: 'unknown tool ' + name }; }
        catch (e) { result = { ok: false, why: String(e.message || e) }; }
        steps.push({ tool: name, args: Object.values(args).filter(v => v !== undefined && v !== '').join(', ') });
        convo.push({ role: 'tool', tool_call_id: tc.id, name: name, content: JSON.stringify(result) });
      }
      continue;
    }
    const said = String(out.text || '').trim();
    if (!said) {
      /* empty completion: answer with the scripted engine rather than a blank bubble */
      const last = [...messages].reverse().find(m => m.role === 'user');
      const fb = core.respond(last ? last.content : '', state, {
        kb: KB, record: tools.record, doctors: tools.doctors,
        actions: {
          book: id => tools.exec.book_appointment(id),
          addMedicine: o => tools.exec.add_medicine(o.label || o.key, o.hours),
        },
      });
      return { mode: 'model', provider: PROVIDER, model: MODEL, reply: fb.html, text: fb.text, state: fb.state || { step: 'idle' }, steps: steps, note: 'empty model completion, answered by the scripted engine' };
    }
    return { mode: 'model', provider: PROVIDER, model: MODEL, reply: textToHtml(said), text: said, state: { step: 'idle' }, steps: steps };
  }
  return {
    mode: 'model', provider: PROVIDER, model: MODEL,
    reply: textToHtml('I could not finish that in one go. Please try again, or ask a pharmacist.'),
    text: 'tool loop exhausted', state: { step: 'idle' }, steps: steps,
  };
}

module.exports = { chat: chat, status: status, KB: KB };
