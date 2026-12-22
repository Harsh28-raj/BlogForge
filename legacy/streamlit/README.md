# BlogForge on Streamlit (earlier version)

This is the first version of BlogForge: one Streamlit app that runs the LangGraph pipeline in the same process as the page. It is kept for reference and because the [public demo](https://blogforge-ai18.streamlit.app/) uses it. New work happens in `backend/` and `frontend/`.

> **It probably cannot write articles any more.** `bwa_backend.py` always uses the Groq model `llama-3.3-70b-versatile`, which [Groq shut down on 16 August 2026](https://console.groq.com/docs/deprecations) for free and developer accounts. To use this version, change the model name in the line `llm = ChatGroq(...)`. Groq recommends `openai/gpt-oss-120b`. We have not tested the old app with it.

| File | What it holds |
|---|---|
| `bwa_frontend.py` | The Streamlit page |
| `bwa_backend.py` | The LangGraph graph, prompts, Tavily search and Gemini images |
| `requirements.txt` | Dependencies, separate from the new backend's |

## Run it

From the repository root, with Python 3.12:

```bash
cd legacy/streamlit
python -m venv .venv
.venv\Scripts\activate          # macOS and Linux: source .venv/bin/activate
pip install -r requirements.txt
```

Create `legacy/streamlit/.env`:

```env
GROQ_API_KEY=your_key
TAVILY_API_KEY=your_key
GOOGLE_API_KEY=your_key
```

Only `GROQ_API_KEY` is required. Without `TAVILY_API_KEY` there is no research. Images also need `pip install google-genai`, which `requirements.txt` does not list. Without the package or `GOOGLE_API_KEY`, each planned image is replaced by a note with its prompt. This version does not read `HUGGINGFACE_API_KEY`, although the old README listed it.

```bash
streamlit run bwa_frontend.py
```

Run it from this folder. Articles (`*.md`) and `images/` are written to the current directory.

## Action needed before this reaches `main`

The files used to be at the repository root, and the deployed demo still starts `bwa_frontend.py` from there. Its **main file path** must become:

```text
legacy/streamlit/bwa_frontend.py
```

Streamlit Cloud cannot change that path on a running app. It also identifies an app by its repository, branch and file path, so moving the file first can leave you unable to manage the app. [Streamlit's instructions](https://docs.streamlit.io/deploy/streamlit-community-cloud/manage-your-app/rename-your-app) are to do it in this order:

1. In the app's settings, copy the secrets somewhere safe and note the subdomain, `blogforge-ai18`.
2. Delete the app.
3. Merge this branch into `main`.
4. Deploy a new app from `main` with the main file path above, the same subdomain and the same secrets.

`requirements.txt` needs no setting. Streamlit Cloud looks for it next to the main file first.

If the branch was merged first and the app is now view-only or missing, the same page explains how to recover.

## Known limits

These are the reasons for the rewrite.

- Each run executes the graph twice: once to stream progress, once to get the result.
- Files are shared by every visitor and disappear when the host restarts.
- Nothing can be cancelled, retried or resumed after the page closes.
- Failed searches are swallowed, so an article can lose its sources without a warning.
