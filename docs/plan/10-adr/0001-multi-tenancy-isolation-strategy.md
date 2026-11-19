# ADR 0001: Multi-Tenancy Data Isolation Strategy

**Status**: ACCEPTED  
**Date**: 2026-11-19  
**Decision Makers**: ChronosAI Core Architecture Team  
**Consulted**: `/ask-matt` · `/codebase-design` · `/domain-modeling`  

---

## 1. Context & Problem Statement

ChronosAI is transitioning from a single-institution demo to a multi-tenant SaaS application serving higher education institutions worldwide. Higher education timetable data contains confidential institutional records (faculty names, workloads, room utilization, curriculum structure). A multi-tenancy architecture must be selected that:
1. Strictly prevents cross-tenant data leakage (IDOR vulnerabilities).
2. Enables instantaneous tenant signup without connection pool exhaustion.
3. Maintains sub-millisecond query performance across millions of timetable sessions.
4. Allows automated, frictionless database migrations as schemas evolve.

---

## 2. Options Considered

### Option 1: Database-Per-Tenant (`chronos_tenant_{id}`)
- Each institution provisions an isolated MongoDB database.
- Dynamic connection switcher routes queries based on authenticated tenant slug.
- *Pros*: Total physical data isolation; easy tenant deletion.
- *Cons*: High connection overhead (MongoDB client connection pool per database rapidly exhausts socket limits on container clusters); slow tenant provisioning during self-service signup; complex cross-database migrations.

### Option 2: Shared Database with Discriminator (`institutionId`) & Tenant-First Compound Indexes (Selected)
- All tenant records reside in a shared MongoDB cluster.
- Every collection features a mandatory `institutionId: Schema.Types.ObjectId` field.
- Every compound index starts with `{ institutionId: 1, ... }`.
- Tenancy is enforced via a centralized Mongoose plugin that intercepts all read/write queries and automatically injects the tenant filter from `AsyncLocalStorage`.
- *Pros*: Instant zero-overhead tenant creation; optimal resource utilization; simple automated migrations via standard Mongoose scripts; index-level tenant partitioning guarantees sub-millisecond lookups.
- *Cons*: Requires rigorous automated integration testing to ensure no controller bypasses tenant context.

---

## 3. Decision

We choose **Option 2: Shared Database with Discriminator (`institutionId`) and Tenant-First Compound Indexes**.

### Key Rules:
1. **Mandatory Plugin**: Every Mongoose schema must register `tenantScopingPlugin`. Manual specification of `where({ institutionId })` in individual controllers is prohibited to eliminate developer omission errors.
2. **Compound Index Invariant**: Every index across the database MUST declare `institutionId: 1` as its leading key (e.g. `{ institutionId: 1, timetableId: 1, educatorId: 1, dayOfWeek: 1, startSlotIndex: 1 }`).
3. **Automated IDOR Test Harness**: Continuous Integration must execute a cross-tenant penetration suite before merging any code, verifying that Tenant A is strictly blocked from reading or mutating Tenant B's data across all endpoints.

---

## 4. Consequences

### Positive
- **Instant Signup**: New institutions are registered in $< 200\text{ms}$ with zero infrastructure provisioning delay.
- **Resource Efficiency**: A single MongoDB connection pool handles thousands of concurrent institutions.
- **Unified Backups & Migrations**: Schema updates run once across the database cluster without needing to loop through hundreds of separate database URIs.

### Negative / Trade-Offs
- Codebase must maintain strict discipline around `AsyncLocalStorage` tenant context propagation.
- Super-admin reporting queries that span multiple institutions must explicitly declare a bypass flag (`{ skipTenantScoping: true }`).
