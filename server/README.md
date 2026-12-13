# HealthVault server

The whole backend in two files, with no dependencies: `hv-server.js` (HTTP,
routing, auth, JSON file store) and `agent.js` (the assistant). It also serves
the phone web app from `../www`.

Putting this online is described step by step in `../DEPLOY.md`. You do not need
anything on this page for that.

## Run it

```bash
ADMIN_PW='choose-something-8-plus' PORT=8787 DATA_DIR=./data node hv-server.js
```

Then open http://localhost:8787.

## Environment

| Variable | Default | What it does |
| --- | --- | --- |
| `PORT` | 8787 | Port to listen on. Render sets this for you. |
| `DATA_DIR` | `./data` | Where `db.json` lives. |
| `ADMIN_PW` | generated | Manager password, used only on the very first boot. If unset or shorter than 8 characters, a random password is generated and printed once to the log. |
| `DEMO_MODE` | `1` | Seeds the demo patient and five demo doctors. `0` starts empty. |
| `LLM_PROVIDER` | `openai` | `openai`, `anthropic` or `gemini`. |
| `LLM_API_KEY` | none | Your key. With no key the assistant runs the scripted engine in `../www/agent-core.js` and says so in the app. |
| `LLM_MODEL` | per provider | Model id, for example `gemini-3.5-flash-lite`. |
| `LLM_BASE_URL` | per provider | Only for an OpenAI-compatible gateway. |
| `WWW_DIR` | `../www` | Where the web app is served from. |

## API

Everything except `/api/health`, `/api/login` and `/api/register` needs
`Authorization: Bearer <token>`.

| Method | Path | Who |
| --- | --- | --- |
| GET | `/api/health` | anyone |
| GET | `/api/version` | anyone |
| POST | `/api/login`, `/api/register` | anyone |
| GET | `/api/state` | signed in, scoped by role |
| GET | `/api/chat/status` | signed in |
| POST | `/api/chat` | patient: `{messages:[{role,content}], state}` |
| POST | `/api/patient/:id/open` | approved doctor, logs the access |
| GET/PUT/DELETE | `/api/users/:id` | scoped by role |
| POST | `/api/appts`, PUT `/api/appts/:id` | patient books, doctor completes, manager manages |
| PUT | `/api/settings` | manager |

## Data

One JSON file, `DATA_DIR/db.json`, written atomically. No database, no
migrations. On a host with an ephemeral disk it resets on restart, which is
explained in `../DEPLOY.md`.
