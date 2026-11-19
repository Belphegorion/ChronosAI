# Dynamic Constraint Policy Engine via Parameterized SAT Encoders

We evaluated allowing administrators to write arbitrary script snippets versus a validated, parameterized JSON constraint schema mapped to pre-compiled CP-SAT encoders. We decided on a strictly typed, parameterized constraint schema (supporting Contiguous Blocks, Temporal Blackouts, Weekly Quotas, and Dispersion Bounds) translated by a deterministic compiler. This prevents arbitrary code execution vulnerabilities, guarantees solver convergence, and allows a Gemini LLM agent to reliably translate natural language HOD requests into valid mathematical parameters.

## Considered Options

- **Arbitrary Python/MiniZinc Script Injection**: High flexibility, but poses severe remote code execution (RCE) security risks, risks syntax crashes during solving, and makes AI agent translation brittle.
- **Fixed Hardcoded Rules Only**: Maximum safety, but fails institutional requirements when an HOD needs a 2-hour lecture block, an excluded day, or a specific weekly quota on short notice.
- **Parameterized Schema with Pre-Compiled SAT Encoders (Selected)**: The system exposes a discrete set of parameterized constraint primitives (`CONTIGUOUS_BLOCK`, `TEMPORAL_BLACKOUT`, `WEEKLY_QUOTA`, `DAILY_SPREAD`, `ROOM_AFFINITY`). Each primitive maps to rigorously tested CP-SAT clauses.

## Consequences

- HODs can safely create, toggle, and combine custom scheduling rules via both visual UI dropdowns and conversational AI prompts.
- All dynamic rules pass through schema validation and domain ID verification before reaching the solver.
- Infeasible combinations trigger the Minimal Unsatisfiable Core (MUS) extractor, which the LLM translates into actionable administrative feedback.
