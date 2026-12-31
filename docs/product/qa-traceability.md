---
title: QA Traceability
description: Feature and user flow acceptance checks mapped to verification evidence.
type: qa
status: active
---

# QA Traceability

| Feature ID | Flow ID | Check | Viewport / Locale | Status | Evidence |
| --- | --- | --- | --- | --- | --- |
| `F-buildup.shell.001` | `UF-F-buildup.shell.001` | `/` renders HTTP 200 in Persian RTL (`lang="fa" dir="rtl"`) | `fa`, curl/TLS | Pass | `HTTP/2 200`, `x-robots-tag: noindex, nofollow`, `<h1>پایه پروژه بیلدآپ آماده است</h1>` on `https://buildup.demo.manova.space/` (2026-12-31) |
| `F-buildup.shell.001` | `UF-F-buildup.shell.001` | `/en` renders HTTP 200 in English LTR (`lang="en" dir="ltr"`) | `en`, curl/TLS | Pass | `HTTP/2 200`, `<h1>Buildup foundation is ready</h1>` on `https://buildup.demo.manova.space/en` (2026-12-31) |
| `F-buildup.shell.001` | `UF-F-buildup.shell.001` | Unknown path returns 404 | curl/TLS | Pass | `404` on `https://buildup.demo.manova.space/does-not-exist` (2026-12-31) |
| `F-buildup.api.001` | — | `GET /api/health` returns healthy service payload | local dev | Pass | `{"status":"ok","service":"buildup-api"}` on `http://127.0.0.1:10076/api/health` (2026-12-31) |
| `F-buildup.shell.002` | `UF-F-buildup.shell.002` | Locale switcher toggles between `/` (`fa`) and `/en` (`en`) preserving route | 390 / 1440 | Pending | Manual browser check |
| `F-buildup.shell.002` | `UF-F-buildup.shell.002` | Theme switcher toggles `.dark` class cleanly with accessible contrast | 390 / 1440 | Pending | Manual browser check |
