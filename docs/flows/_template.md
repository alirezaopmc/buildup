---
id: UF-F-buildup.<module>.001 # matches feature ID F-buildup.<module>.001
module: <module>
personas: []                  # who does this job
devices: [phone, desktop]
routes: []                    # e.g. /<route>, /en/<route>
permissions: []               # permission keys the flow checks
entitlement: none             # module entitlement key, or none
status: draft                 # draft | approved | implemented
---
<!-- Copy to docs/flows/<module>/<flow>.md. Owner approves this spec before UI code starts; record approval in docs/ui/decisions.md. -->

# <Flow name>

## Job

_The user's job in one or two sentences, in their words._

## Entry points

_Where the user starts this flow: nav item, button, link, or notification._

## Steps

_Numbered. For each step: what the user does, then what they see._

1. ...

## States

_Keep only the states that apply to this flow._

- Loading: _what the user sees while data loads_
- Empty: _what the user sees with no data_
- Error: _what the user sees when a request fails_
- No permission: _what the user sees without the permission_
- Module off: _what the user sees when the module is disabled_
- Not in plan: _what the user sees when the plan does not include the flow_
- Limit reached: _what the user sees at a plan or quota limit_

## Rules

_Business and UI rules for this flow. Link `docs/ui/rules.md` instead of copying it._

## Acceptance

_Given, When, Then. One line per case._

- Given … When … Then …

## Screens

_The approved target per step: kit template, existing page to follow, or approved draft (link and approval date)._

## Open questions

_Unanswered questions only. Answers move to `docs/ui/decisions.md` or into this spec._
