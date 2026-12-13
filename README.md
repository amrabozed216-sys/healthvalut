# HealthVault

One health record that follows the patient between phones: patient, doctor and
manager on the same server, with a conversational assistant that reads the
record before it answers.

Prototype only. All data is made up. Not a medical device. The drug dataset is
about thirty hand-written entries and has not been reviewed by a pharmacist.

## What is in here

```
server/hv-server.js   the whole backend: node:http, a JSON file store, role-based API
server/agent.js       the assistant: tools, model providers, no-key fallback
www/                  the phone web app (plain HTML, CSS and JavaScript)
render.yaml           one-click deploy config for Render's free plan
DEPLOY.md             click-by-click instructions to put it online
```

No dependencies. Node 20 or newer. Nothing to build.

## Run it locally

```bash
ADMIN_PW='choose-a-password' PORT=8787 node server/hv-server.js
```

Then open http://localhost:8787 and click **Open demo patient**.

Demo accounts (made-up data):

- patient: `sara.demo@healthvault.app` / `Demo@1234`, patient number `HV-100001`
- doctors: `dr1@demo.healthvault.app` to `dr5@demo.healthvault.app` / `Demo@1234`
- manager: `admin@healthvault.app` / whatever you set as `ADMIN_PW`

## The assistant

Two modes behind one interface:

- **Model.** Set `LLM_PROVIDER` (`gemini`, `openai` or `anthropic`),
  `LLM_API_KEY` and optionally `LLM_MODEL`. The model gets tools that read and
  write the real record: read the record, check a medicine, list doctors, book an
  appointment, add a medicine, read labs.
- **Simulated.** With no key, a scripted safety engine in `www/agent-core.js`
  answers instead. It really screens, checks and books, but the wording is fixed,
  and the app says so in a banner.

Red flags always come first: chest pain, breathlessness, one-sided weakness,
slurred speech, sudden severe headache, fainting, heavy bleeding and similar
stop the conversation and point to 123 or an emergency department.

## Data

One JSON file, `DATA_DIR/db.json`, written by the server. On a free host with an
ephemeral disk it resets on restart; `DEPLOY.md` explains the paid option.

## Tests

The test suite needs a browser driver, so it is not in this package. It covers
the API, three-phone browser flows, the assistant's multi-turn behaviour and the
model tool loop against a local mock provider.
