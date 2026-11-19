# Hybrid CP-SAT and Neuro-Symbolic Timetabling Engine

We evaluated pure Genetic Algorithms, pure Large Language Models, and Constraint Programming solvers for university course timetabling. We decided to build a hybrid neuro-symbolic architecture pairing Google OR-Tools CP-SAT (SAT-based Constraint Programming) as the deterministic mathematical solver with a Gemini LLM agent for natural language rule parsing, dynamic disruption handling, and substitution explanations. This guarantees mathematical conflict freedom and optimality bounds within seconds while retaining fluid conversational human interaction.

## Considered Options

- **Pure Genetic Algorithms (GA)**: Traditional choice in academic prototypes. Rejected because GAs are non-deterministic, struggle to prove mathematical infeasibility, degrade rapidly with high constraint density, and often violate hard constraints in complex multi-cohort colleges.
- **Pure LLM Generation (Direct Prompting)**: Prompting an LLM to generate a full semester timetable. Rejected because LLMs suffer from combinatorial hallucination, cannot navigate NP-hard search spaces ($O((R \times T)^{S \times C})$), and routinely violate non-overlapping teacher/venue constraints.
- **Pure CP-SAT Solver**: Solves the mathematical problem optimally, but lacks intuitive natural-language constraint intake, cannot explain trade-offs to non-technical department deans, and cannot dynamically handle unpredictable human disruption requests in natural language.
- **Hybrid Neuro-Symbolic (Selected)**: The LLM parses human intents and institutional preferences into formal constraint parameters and penalty weights, the CP-SAT engine deterministically proves feasibility and generates optimal schedules, and the LLM interprets the result and reasons about real-time substitutions.

## Consequences

- All core scheduling constraints are mathematically guaranteed to be 100% clash-free with zero hallucinations.
- Infeasible constraint sets (e.g., more contact hours required than available rooms) return formal minimal unsatisfiable cores (MUS) that the system explains to users in plain English.
- The backend requires a Python worker microservice running Google OR-Tools alongside the API service.
