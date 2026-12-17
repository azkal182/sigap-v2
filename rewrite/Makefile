SHELL := /usr/bin/env bash
.DEFAULT_GOAL := help

ENV_FILE := .env
COMPOSE := docker compose --env-file $(ENV_FILE) -f compose.yaml

.PHONY: help env-check install dev backend frontend migrate \
	db-up db-stop db-status db-logs \
	check check-backend check-frontend check-openapi openapi-gen check-v7

help: ## Tampilkan daftar perintah SIGAP Rewrite
	@echo "SIGAP Rewrite — Perintah Pengembangan Lokal"
	@echo "Jalankan dari folder rewrite/ (make <target>) atau dari root repo (make -C rewrite <target>)."
	@echo ""
	@awk 'BEGIN {FS = ":.*## "} /^[a-zA-Z0-9_-]+:.*## / {printf "  %-16s %s\n", $$1, $$2}' $(MAKEFILE_LIST)

env-check: ## Periksa keberadaan rewrite/.env dan variabel DB wajib (tanpa mencetak secret)
	@test -f "$(ENV_FILE)" || { echo "Missing rewrite/.env (salin dari rewrite/.env.example)" >&2; exit 1; }
	@set -a && . "./$(ENV_FILE)" && set +a && \
		test -n "$${SIGAP_REWRITE_DB_PASSWORD:-}" || { echo "SIGAP_REWRITE_DB_PASSWORD belum diisi di rewrite/.env" >&2; exit 1; }
	@echo "OK: rewrite/.env valid."

install: ## Pasang dependensi frontend dan OpenAPI tooling (--frozen-lockfile)
	pnpm --dir frontend install --frozen-lockfile
	pnpm --dir openapi install --frozen-lockfile

db-up: env-check ## Nyalakan container PostgreSQL lokal (db-rewrite)
	$(COMPOSE) up -d db-rewrite

db-stop: env-check ## Hentikan container Compose tanpa menghapus volume data persisten
	$(COMPOSE) stop

db-status: env-check ## Lihat status container database Compose
	$(COMPOSE) ps

db-logs: env-check ## Ikuti log container db-rewrite
	$(COMPOSE) logs -f db-rewrite

migrate: env-check ## Jalankan migrasi SQLx terhadap db-rewrite lokal
	bash scripts/dev-local.sh --migrate-only

backend: env-check ## Jalankan backend Rust lokal (127.0.0.1:3001)
	bash scripts/run-local-backend.sh

frontend: ## Jalankan frontend Vite dev server (127.0.0.1:5173)
	pnpm --dir frontend run dev

dev: env-check ## Nyalakan DB + migrasi + backend + frontend sekaligus (Ctrl+C untuk berhenti)
	bash scripts/dev-local.sh

check-backend: ## Jalankan cargo fmt --check, clippy -D warnings, dan unit test Rust
	cd backend && cargo fmt --check && cargo clippy --offline --locked --all-targets -- -D warnings && cargo test --offline --locked

check-openapi: ## Verifikasi sinkronisasi OpenAPI YAML, tipe frontend, dan daftar rute
	pnpm --dir openapi run check
	pnpm --dir openapi run check:routes

openapi-gen: ## Regenerasi src/lib/api.generated.ts dari openapi/openapi.yaml
	pnpm --dir openapi run generate

check-frontend: ## Jalankan oxlint, tsc, vitest, build, dan cek 0 <select> native
	cd frontend && pnpm run lint && pnpm run typecheck && pnpm run test -- --maxWorkers=2 && pnpm run build && ! grep -rn "<select" src/

check: check-backend check-openapi check-frontend ## Jalankan seluruh pemeriksaan cepat (backend, OpenAPI, frontend)

check-v7: ## Jalankan gerbang kesiapan penuh V7 (termasuk rehearsal & rollback Docker)
	bash scripts/check-v7-readiness.sh
