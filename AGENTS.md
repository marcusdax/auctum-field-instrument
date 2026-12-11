# AGENTS.md

Read this before your first change. The full spec and sprint plan are in [docs/platform/HANDOFF.md](docs/platform/HANDOFF.md); the living copy is the AUCTUM Platform handoff doc.

### House rules every agent follows

1. Money is `numeric(14,4)` in SQL and a decimal string in JSON. Weights are integer grams.
2. No polymorphic foreign keys. A row that can point at a lot or a container has two nullable columns and a check that exactly one is set.
3. Evidence, events and audit rows are insert-only; a correction is a new row that names the one it corrects.
4. A blocked state always carries a reason code, a sentence a person can read, and a remedy.
5. Every computed figure stores its working (inputs and formula version) next to the result.
6. Decisions that need a person are flagged, never assumed: the code raises `DecisionNeeded` with the question.

## Agent build-out protocol

Agents build; people approve anything that cannot be undone. One lead agent owns each sprint, breaks it into tickets, hands tickets to specialist agents, and merges only what passes review and the done-when test. The repo's `AGENTS.md` carries this section so every agent reads it before its first change.

### Roles

| Role | Agent or skill | Owns | Must not |
| --- | --- | --- | --- |
| Sprint lead | `superpowers:writing-plans`, `superpowers:subagent-driven-development` | Ticket plan, order, merges | Merge its own unreviewed code |
| Domain engineer | `feature-dev:code-architect`, `backend-design:component-architect` | `packages/domain`, `packages/chain`, desk API | Change a rule without a failing test first |
| Schema reviewer | `backend-design:schema-reviewer`, `backend-design:review-migration` | Every migration | Approve a migration that locks a large table or drops data |
| Security reviewer | `backend-design:security-reviewer`, `agentic-council:Guardian` | Row security, rules, relay, secrets | Skip the cross-tenant tests |
| Front-end engineer | `frontend-design`, Astryx CLI docs, Figma | `apps/desk`, `packages/tokens` | Add colours outside the tokens |
| Mobile engineer | `agentic-council:Pathfinder` | `apps/field`, Capacitor, offline | Weaken device storage or permissions |
| Data and ML engineer | Roboflow skills, `scientific-agent-skills` | `services/vision`, `services/eo`, `services/forecast` | Ship a model without per-class evaluation |
| Researcher | Consensus, SciSpace, Wiley, Lacuna | Sources for each ADR | State a method claim without a citation |
| QA engineer | `superpowers:verification-before-completion`, Playwright | End-to-end and contract tests | Mark done without running the test |
| Code reviewer | `code-review:code-review`, `feature-dev:code-reviewer` | Every pull request | Approve its own author's work |

### Ticket template

```markdown
## <Verb> <thing> (Sprint N)
Why: <business outcome in one line>
Files: <paths>
Test first: <the failing test, by name, and what it asserts>
Done when: <observable result>
Out of scope: <what not to touch>
Decisions needed: <questions for a person, or none>
```

### Definition of done

- [ ] Failing test written first, now passing; coverage of new domain code at least 90%
- [ ] Typecheck, lint, unit, rules, contract and end-to-end tests green in CI
- [ ] Migration reviewed; rollback written and tried on a copy
- [ ] Every blocked state has a reason code, a sentence and a remedy
- [ ] Money and weights follow the house rules; working stored
- [ ] No personal data in logs, events or model calls (CI scan passes)
- [ ] Screens meet WCAG 2.2 AA (axe check) and the performance budget
- [ ] Feature flag in place; release note written
- [ ] Reviewed by a different agent and, for security or money changes, by a person

### Stop and ask a person before

1. Deploying to production, or changing production data.
2. Submitting a filing to TRACES-NT or sending any message to a buyer, farmer or collector.
3. Placing an outbound phone call.
4. Changing a grading table, price floor, pass-through share, moisture band or tolerance.
5. Adding a dependency with a non-permissive licence, or any paid service.
6. Deleting anything: files, branches, tables, records.

### Repo layout agents work in

```text
auctum-platform/
  apps/field          AUCTUM Field (moved in with history)
  apps/desk           Importer's Desk web
  packages/chain      hash chain, Merkle seals, signatures
  packages/domain     EUDR, intake, audit, payment, container, gate rules
  packages/contracts  event and API schemas (Zod, JSON Schema, OpenAPI)
  packages/tokens     AUCTUM design tokens
  services/ingest     packet verification and outbox
  services/desk-api   desk REST API
  services/relay      AI relay (Python)
  services/vision     defect model and OCR (Python)
  services/eo         earth observation (Python)
  services/forecast   price bands and scenarios (Python)
  services/assistant  AG-UI Ask the Ledger (Python)
  tools/filing-pack   Sprint 0 CLI
  infra/              Terraform for Cloud Run, Pub/Sub, Cloud SQL, buckets
  docs/adr/           decisions, numbered from 0005
  AGENTS.md           this protocol
```
