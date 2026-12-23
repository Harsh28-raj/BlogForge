# Shortcuts for macOS, Linux and WSL. On Windows use scripts/dev.ps1.
# Run `make` to list the targets.

PYTHON ?= python3.12
VENV := backend/.venv
PY := .venv/bin/python

.DEFAULT_GOAL := help
.PHONY: help setup setup-backend setup-frontend dev dev-backend dev-frontend \
        check check-backend check-frontend format e2e up down

help: ## List the targets
	@grep -E '^[a-z0-9-]+:.*##' $(MAKEFILE_LIST) | awk -F ':.*## ' '{printf "  %-16s %s\n", $$1, $$2}'

setup: setup-backend setup-frontend ## Install everything and create the .env files

setup-backend:
	test -d $(VENV) || $(PYTHON) -m venv $(VENV)
	cd backend && $(PY) -m pip install -r requirements.txt -r requirements-dev.txt
	test -f backend/.env || cp backend/.env.example backend/.env

setup-frontend:
	cd frontend && npm ci
	test -f frontend/.env || cp frontend/.env.example frontend/.env

dev: ## Start the API (8000) and the web app (5173)
	@$(MAKE) -j2 dev-backend dev-frontend

dev-backend: ## Start only the API
	cd backend && $(PY) -m uvicorn app.main:app --reload --reload-dir app --port 8000 --no-proxy-headers

dev-frontend: ## Start only the web app
	cd frontend && npm run dev -- --port 5173 --strictPort

check: check-backend check-frontend ## Run what CI runs, except browser tests

check-backend:
	cd backend && $(PY) -m ruff check . && $(PY) -m ruff format --check . && $(PY) -m pytest

check-frontend:
	cd frontend && npm run lint && npm run typecheck && npm test && npm run build

format: ## Format the backend
	cd backend && $(PY) -m ruff format . && $(PY) -m ruff check --fix .

e2e: ## Run the Playwright browser tests
	cd frontend && npm run test:e2e

up: ## Build and start the Docker stack
	docker compose up --build --detach --wait

down: ## Stop the Docker stack, keeping its data
	docker compose down
