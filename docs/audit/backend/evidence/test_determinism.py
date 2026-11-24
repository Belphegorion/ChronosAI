import sys
import os
import json

sys.path.insert(0, os.path.abspath('apps/solver'))
sys.path.insert(0, os.path.abspath('audit-tmp'))

from fuzz_runner import generate_random_instance
from solver_engine import SolverEngine

def test_determinism():
    payload1 = generate_random_instance(seed=12345, is_infeasible=False)
    payload1.solveOptions.randomSeed = 42
    payload1.solveOptions.searchWorkers = 1 # single worker for strict deterministic search

    engine1 = SolverEngine(payload1)
    res1 = engine1.solve()

    payload2 = generate_random_instance(seed=12345, is_infeasible=False)
    payload2.solveOptions.randomSeed = 42
    payload2.solveOptions.searchWorkers = 1

    engine2 = SolverEngine(payload2)
    res2 = engine2.solve()

    s1 = [s.model_dump() for s in res1.sessions]
    s2 = [s.model_dump() for s in res2.sessions]

    match = (s1 == s2)
    print(f"Determinism test (same seed 42, 1 worker): match={match}, sessions count={len(s1)}")
    if not match:
        print("Diff:", len(s1), len(s2))

    # Test with default multi-worker (4 workers)
    payload3 = generate_random_instance(seed=12345, is_infeasible=False)
    payload3.solveOptions.randomSeed = 42
    payload3.solveOptions.searchWorkers = 4

    engine3 = SolverEngine(payload3)
    res3 = engine3.solve()

    payload4 = generate_random_instance(seed=12345, is_infeasible=False)
    payload4.solveOptions.randomSeed = 42
    payload4.solveOptions.searchWorkers = 4

    engine4 = SolverEngine(payload4)
    res4 = engine4.solve()

    s3 = [s.model_dump() for s in res3.sessions]
    s4 = [s.model_dump() for s in res4.sessions]
    multi_match = (s3 == s4)
    print(f"Determinism test (same seed 42, 4 workers): match={multi_match}, sessions count={len(s3)}")

    with open("docs/audit/backend/evidence/determinism_test.json", "w") as f:
        json.dump({
            "single_worker_match": match,
            "multi_worker_match": multi_match,
            "sessions_count": len(s1),
            "status": res1.status
        }, f, indent=2)

if __name__ == "__main__":
    test_determinism()
