# AI-Assisted HOD Constraint Pipeline: Risk Assessment and Hardening Report

## 1. Architecture Overview

The HOD constraint pipeline operates as a strict multi-stage funnel where the LLM acts solely as an untrusted structured translator, never as a validator or solver author:

```
HOD Prompt (untrusted string, <= 400 chars)
  -> [1] Input Sanitization & Prompt-Injection Guard (control char strip, pattern firewall)
  -> [2] Closed-Domain Unsupported Intent Check (HR, payroll, grading, hardware, vague prompts)
  -> [3] Cached / Deterministic + Pinned Gemini LLM Translation (temp=0, JSON mode, bounded retries, circuit breaker)
  -> [4] Strict Zod Schema Validation (AIModelOutputSchema, closed 5-type RuleType whitelist or 'unsupported')
  -> [5] Deterministic Semantic & Rule-Contradiction Engine (days, slot bounds, breaks, quotas, entity lookup, rule conflicts)
  -> [6] Short CP-SAT Feasibility Dry-Run (2s isolated probe before persistence; degrades safely offline)
  -> [7] Immutable AIConstraintAudit Record + DynamicHODRule Persistence
```

## 2. Identified Risks and Mitigations Applied

| Risk Area | Baseline Vulnerability | Implemented Mitigation |
| :--- | :--- | :--- |
| Arbitrary / Invalid Output | Unvalidated JSON.parse directly cast into DB payload | Strict `AIModelOutputSchema` discriminated union (`supported` vs `unsupported`); bounded 2-attempt retry with strict correction hint |
| Unsupported Constraints | Silently fell back to `CONTIGUOUS_BLOCK` bound to `offerings[0]` | Explicit domain pre-filter + LLM `status: "unsupported"` branch returning HTTP 422 with zero fallback guessing |
| Missing / Hallucinated Entities | Regex fallback bound unknown courses/faculty to `offerings[0]` | `matchEntitiesFromText` detects unmapped course codes (`[A-Z]{2,6}\d{3,4}`) and faculty titles (`Dr./Prof.`) and fails closed |
| Prompt Injection & Secret Leakage | Raw prompt concatenated directly into Gemini payload | Control-char stripping, 400-char limit, regex injection firewall, `<untrusted_hod_constraint>` data fencing, system prompt excludes secrets and cross-tenant data |
| Non-Determinism & Drift | Unpinned model config, no prompt versioning or audit table | `temperature: 0`, pinned `PINNED_GEMINI_MODEL`, `PROMPT_VERSION = "hod-constraint-v2.0.0"`, full `AIConstraintAudit` trail (`rawPrompt`, `rawModelOutput`, `validatedSpec`, `verdict`) |
| LLM Downtime / Latency / Cost | Direct `fetch` without timeout, retries, circuit breaker, or cache | 5s `AbortController` timeout, jittered backoff, 3-failure circuit breaker (60s cooldown), SHA-256 translation cache, per-tenant daily token cap, `createAiAssistRateLimiter`, deterministic offline NLP continuity |
| Silent Infeasibility on Save | Only checked pairwise regex rules, missed multi-constraint solver clashes | Optional 2s CP-SAT feasibility dry-run rejects mathematically infeasible hard rules before DB write |
| Cross-Department Escalation | `/rules/ai-assist` lacked `requireDepartmentScope()` | Added `requireDepartmentScope()` + `req.user.departmentId` lock for `HOD` role |

## 3. Remaining Residual Risks & Next Steps

1. **Multi-Constraint Natural Language Decomposition**: Prompts expressing two rules in one sentence (e.g., *"Dr. X off Friday AND max 1 class per day"*) currently map to the primary detected rule type (`TEMPORAL_BLACKOUT`). Supporting an array of specs (`specs: []`) behind an explicit batch preview UI is recommended if HODs regularly submit compound sentences.
2. **Distributed Rate Limit & Token Accounting**: The per-tenant daily token counter and `parsedOutputCache` currently use in-process `Map` storage when Redis is unavailable. Multi-replica deployments should set `REDIS_URL` and migrate token counters to atomic `INCRBY` + daily key TTL in Redis.
3. **Solver Dry-Run Timeout Under Extreme Load**: Because dry-run uses a 2s time budget and degrades silently when the solver is unreachable, large multi-department edge contradictions might only surface during full timetable generation unless the solver microservice is healthy and co-located.
4. **Live LLM Regression Drift**: While all 45 evaluation cases pass 100% deterministically and mocked LLM schema-retry/circuit-breaker paths are automated, running the 45-case suite periodically against live Gemini staging keys should be part of prompt/model upgrade checklists whenever `PINNED_GEMINI_MODEL` or `PROMPT_VERSION` changes.
