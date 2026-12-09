# Changelog

## 0.1.0 — 2026-12-09

- First version: work orders on the Hostio board (artifact db, collection `orders`).
- Skills: `board` (protocol), `handover`, `sync`, `next`, `done`, `block`, `request`, `status`, `doctor`.
- Hooks: SessionStart context per team; Stop reminders for unpublished task rows (backend) and unreported commits (frontend, mobile).
- `hostio-kit` helper; `extract-handover.mjs` and `apply-status.mjs` for the backend docs; 14 tests.
