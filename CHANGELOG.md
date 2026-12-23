# Changelog

Changes that people who use or run BlogForge would notice. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

The single Streamlit app becomes a separate backend and frontend.

### Added

- FastAPI backend with a versioned HTTP API, described in `docs/API.md`.
- React frontend with a live view of each run, a library, an editor, insights and settings.
- Articles, images and usage are kept in SQLite or Postgres.
- Runs can be stopped and retried, and continue when the page is closed.
- Options for length, tone, reader, article type, language, date, research and images.
- Rewriting of one section, compared side by side before it is accepted.
- SEO and readability checks that update when the article is edited.
- Export to HTML, Word and ZIP, printing to PDF, and copying as rich text.
- Demo mode, which needs no API keys.
- Daily limits for each workspace, each network address and the whole installation.
- Gemini as a fallback for text, and Hugging Face FLUX for images.
- Docker Compose stack, Render blueprint, CI and documentation.

### Changed

- The default Groq model is now `openai/gpt-oss-120b`. The old one, `llama-3.3-70b-versatile`, was shut down by Groq on 16 August 2026. Set `GROQ_MODEL` to change it.
- A failed image no longer puts an error note in the article. The article completes without it.
- Failed searches are now reported on the article. Before, they were ignored without a message.
- The Streamlit app moved to `legacy/streamlit/`. **If you run it on Streamlit Cloud, read [its README](legacy/streamlit/README.md) before you merge.**

### Fixed

- The pipeline ran twice for each article: once to show progress and once to get the result.
- Visitors to one server could see each other's articles.
