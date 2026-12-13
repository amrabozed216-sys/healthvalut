# Putting HealthVault online, click by click

This puts the app on the internet for free, at an address like
`https://healthvault-xxxx.onrender.com`, with a real model answering in the
assistant. You need three free accounts: Google (for the key), GitHub (to hold
the files) and Render (to run them). No credit card is needed for any of them.
Nothing here needs git or a terminal.

You will do it in this order:

1. Get a Gemini API key.
2. Put the files in a new GitHub repository.
3. Point Render at that repository and paste the two secrets.
4. Open the site and check it.

---

## 1. Get a Gemini API key (5 minutes)

1. Open https://aistudio.google.com/apikey and sign in with your Google account.
2. Click **Create API key**. If it asks you to pick a project, accept the
   default one.
3. Copy the key. It looks like a long random string starting with `AIza`.
4. Keep it private. Do not put it in the repository, in a message, or in a
   screenshot. You will paste it into Render in step 3.

The free tier is enough for a demo. You can see the limits on that same page.

## 2. Put the files in a GitHub repository (5 minutes)

1. Open https://github.com and sign in, or create a free account.
2. Click the **+** at the top right, then **New repository**.
3. Name it `healthvault`. Choose **Public**. Leave everything else as it is.
   Click **Create repository**.
4. On the new empty repository page, click the link that says
   **uploading an existing file**.
5. Unzip the package you were given. Drag these into the browser window,
   all at once:

   - the folder `server`
   - the folder `www`
   - the file `package.json`
   - the file `render.yaml`
   - the file `README.md`
   - the file `DEPLOY.md`
   - the file `.gitignore`

   Drag the folders themselves, not the zip file. If your browser hides
   `.gitignore`, that is fine, the app works without it.
6. Wait until the file list appears, then click **Commit changes**.

You should end up with a repository whose front page shows `server`, `www`,
`package.json`, `render.yaml`, `README.md` and `DEPLOY.md`.

## 3. Run it on Render (10 minutes)

1. Open https://render.com and click **Get Started**. Sign up **with GitHub**
   and approve the access it asks for. No card is requested.
2. In the Render dashboard click **New +** and choose **Blueprint**.
3. Pick the `healthvault` repository you just created, then click **Connect**.
4. Render reads `render.yaml` and shows a service called `healthvault` with two
   values it needs from you:

   - **ADMIN_PW**: choose the manager password. Eight characters or more. Write
     it down, you will use it to sign in as the manager.
   - **LLM_API_KEY**: paste the Gemini key from step 1.

5. Click **Apply** (or **Deploy**). The first build takes two or three minutes.
6. When the status turns **Live**, open the address Render shows, something like
   `https://healthvault-abcd.onrender.com`.

## 4. Check that it works (2 minutes)

1. On the sign-in screen click **Open demo patient**. You land on Home.
2. Open the **Assistant** tab. The banner at the top should say **Live model:
   gemini / gemini-3.5-flash-lite**. If it says "Simulated assistant", the key
   did not reach the server: see Fixing problems below.
3. Type `I have a headache` and send. It should ask you the red-flag questions
   before giving advice, then tell you ibuprofen is not for this patient because
   of warfarin, and offer paracetamol.
4. Type `book a doctor`, then `1`. The appointment should appear in **Doctors**
   under "My appointments".
5. Sign out, then sign in as the manager to see the same appointment:
   email `admin@healthvault.app`, password whatever you set as ADMIN_PW.

The five demo doctors all use the password `Demo@1234`:
`dr1@demo.healthvault.app` (Internal Medicine), `dr2` (Family Medicine),
`dr3` (Endocrinology), `dr4` (Cardiology), `dr5` (Pediatrics). All are already
approved.

---

## The environment variables

Render takes these from `render.yaml`, so you only type the two marked
"asks you".

| Variable | Set by | What it is |
| --- | --- | --- |
| `ADMIN_PW` | you, in Render | Manager password, 8+ characters. Also used on every restart. |
| `LLM_API_KEY` | you, in Render | Your Gemini key. Never put this in the repository. |
| `LLM_PROVIDER` | render.yaml | `gemini`. Change to `openai` or `anthropic` if you switch provider. |
| `LLM_MODEL` | render.yaml | `gemini-3.5-flash-lite`. Use any model id your provider offers. |
| `DEMO_MODE` | render.yaml | `1` keeps the demo patient and doctors. `0` starts with no data. |
| `PORT` | Render, automatic | Do not set it. Render tells the app which port to use. |
| `DATA_DIR` | optional | Only if you attach a paid disk. Otherwise the data file lives beside the code. |

## What the free plan means in practice

- **It sleeps.** After 15 minutes with no visitors the service stops and the
  next visit takes about a minute to wake it. Open the link a minute before you
  show it to anyone.
- **Data resets.** The free plan has no persistent disk, so the record goes back
  to the seeded demo patient and the five demo doctors whenever it restarts or
  wakes. The manager password survives because it comes from `ADMIN_PW`.
- **750 hours a month**, which is enough for one service running all month.
- **Model cost.** A conversation turn is roughly 800 input tokens and 150
  output, which is a fraction of a cent on the free tier and well under a cent
  even on paid. Ten turns costs less than one Egyptian pound.

## Fixing problems

- **Build failed.** Open the service in Render, click **Logs**, read the last red
  lines. The usual cause is a missing file in the repository, so check that
  `server` and `www` are both there with their contents.
- **Assistant says "Simulated assistant".** The key is missing or wrong. Go to
  the service, **Environment**, check `LLM_API_KEY` is filled and `LLM_PROVIDER`
  is `gemini`, then **Manual Deploy > Deploy latest commit**.
- **Model error in the chat, like "model not found".** The `LLM_MODEL` value does
  not exist for that provider. Copy an exact model id from the provider's model
  list and change it in **Environment**.
- **Page takes a minute to load.** That is the free plan waking up, not a bug.
- **Everyone was signed out.** The service restarted and the session store is in
  the data file. Sign in again; the demo accounts are unchanged.

## If you later want data to survive

Attach a disk on the paid Starter plan (7 US dollars a month), set
`DATA_DIR=/data`, and uncomment the `disk:` block at the bottom of
`render.yaml`. After that, records, bookings and accounts persist between
restarts.
