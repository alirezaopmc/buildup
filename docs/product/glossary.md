---
title: Glossary
description: Shared Persian and English domain vocabulary for Buildup.
type: glossary
status: active
---

# Glossary

Keep canonical Persian (`fa`) and English (`en`) terms aligned across specs, UI messages, and code.

| English term | Persian term (`fa`) | Code identifier | Definition |
| --- | --- | --- | --- |
| Buildup | بیلدآپ | `buildup` | Product name |
| Source | منبع داده | `Source` | An external business web application connected read-only to Buildup (e.g., Fryto). |
| Domain Pack | بسته دامنه | `SourcePack` | Self-contained folder holding a source's `manifest.json`, compact `context/*.md` docs, read-only `adapter.ts`, and optional snapshots. |
| Source Manifest | مانیفست منبع | `SourceManifest` | Versioned JSON describing a source's sitemap, read-only capabilities, and semantic caveats. |
| Sitemap Graph | نقشه صفحات | `SiteMapGraph` | Structured map of read-only pages, URL patterns, breadcrumbs, and backing endpoints in a target app. |
| Read-Only Capability | قابلیت فقط‌خواندنی | `CapabilityDefinition` | Typed, strictly non-mutating (`mutating: false`) query tool exposed to the agent and computed deterministically. |
| Progressive Disclosure | بارگذاری مرحله‌ای زمینه | `read_domain_doc` | Loading compact per-page/metric docs on demand rather than dumping all specs into every prompt. |
| Snapshot Fallback | داده جایگزین ذخیره‌شده | `snapshot_fallback` | Cached normalized read-only data served when the live upstream fails, stamped with `dataMode: "snapshot"` and `asOf`. |
| Widget Spec | مشخصات ویجت | `WidgetSpec` | Zod-validated declarative JSON describing a visual insight widget (type, title, unit, series, provenance, drill-down). |
| Widget Registry | رجیستری ویجت‌ها | `WidgetRegistry` | Curated frontend map connecting `WidgetSpec.type` to tokenized `@manovaspace/ui` + Recharts components. |
| Domain Context Inspector | بازرس زمینه دامنه | `DomainContextInspector` | UI drawer displaying the active source's status, sitemap, read-only capabilities, and markdown context docs. |
| Read Audit Log | گزارش حسابرسی خواندن | `read_audit_log` | Immutable log of every capability execution (`actor_id`, `source_id`, `capability_id`, `data_mode`, `duration_ms`). |
| Fryto (Falak) | فرایتو (فلک) | `fryto` | First MVP target source (`https://fryto.falak.demo.manova.space/`) covering restaurant logistics and transactions. |
| Provider / Supplier | تامین‌کننده | `provider` | External vendor supplying goods/services in restaurant logistics (domain term inside Fryto pack). |
| Transaction | تراکنش | `transaction` | Recorded financial or operational ledger entry (domain term; exact semantics defined per Domain Pack). |
| Audit Log (Target) | لاگ حسابرسی | `auditLog` | Append-only history record in target systems capturing actor, action, timestamp, and before/after diff. |
