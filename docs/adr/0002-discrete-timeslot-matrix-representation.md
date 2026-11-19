# Discrete Timeslot Matrix Representation

We evaluated continuous interval time scheduling (arbitrary start and end timestamps) versus discrete timeslot matrix indexing. We decided to model institutional schedules as a fixed, discrete grid matrix of standard timeslots (e.g., 5 days × 8 slots = 40 discrete slots per week). This formulation maps directly to Boolean decision variables ($X_{s,v,t} \in \{0, 1\}$) inside SAT and Integer Programming solvers, reducing solving time from exponential minutes to sub-second compilation while reflecting collegiate bell schedules.

## Considered Options

- **Continuous Time Intervals (Arbitrary Floating Timestamps)**: High flexibility, but inflates the search space exponentially, requires expensive continuous non-overlap checks, and introduces awkward slivers of unusable time between misaligned lectures.
- **Discrete Standardized Timeslots (Selected)**: Aligns with institutional reality (classes begin on the hour/half-hour according to institutional bells). Enables compact Boolean and interval variables, fast bitwise conflict checking, and instant 2D grid rendering on web frontends.
