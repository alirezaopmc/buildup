---
title: State Machines
description: Lifecycle statuses, allowed transitions, actors, and terminal states for Buildup domain entities.
type: spec
status: draft
---

# State Machines

> Status: **Draft** — no domain entities defined yet (`OQ-product.1`).

Add one section per stateful domain entity using the table below.

## Template: `<Entity>`

- **States:** `draft` → `active` → `archived`
- **Terminal states:** `archived`

| From | Action | To | Actor | Guard / rule |
| --- | --- | --- | --- | --- |
| `draft` | Publish | `active` | _TBD_ | Validation passes |
| `active` | Archive | `archived` | _TBD_ | _TBD_ |
