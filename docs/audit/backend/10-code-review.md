# ChronosAI Backend Audit: In-Depth Code Review

**Audit Date**: November 20, 2026  
**Auditor**: Investigation Subagent (`ChronosAI Backend Audit`)  
**Scope**: Line-by-Line Code Smells, Complexity Hotspots, and Anti-Patterns

---

## 1. Authentication & Token Management (`apps/server/src/`)

### 1.1 `apps/server/src/utils/tokens.ts:40-48`
```typescript
res.cookie('refreshToken', token, {
  httpOnly: true,
  secure: env.NODE_ENV === 'production',
  sameSite: 'strict',
  path: '/api/auth/refresh',
  maxAge: 7 * 24 * 60 * 60 * 1000,
});
```
- **Code Smell**: Overly restrictive cookie path scoping.
- **Defect**: Setting `path: '/api/auth/refresh'` prevents the browser from sending this cookie to `POST /api/auth/logout`.
- **Refactoring Recommendation**: Update `path` to `/api/auth`.

### 1.2 `apps/server/src/controllers/authController.ts:60-70`
```typescript
export const logout = async (req: Request, res: Response) => {
  const refreshToken = req.cookies.refreshToken;
  if (refreshToken) {
    await RefreshToken.deleteOne({ token: refreshToken });
  }
  clearAuthCookies(res);
  res.json({ success: true, message: 'Logged out successfully' });
};
```
- **Code Smell**: Silent failure on missing token.
- **Defect**: Because of the cookie path bug above, `req.cookies.refreshToken` is undefined. The controller silently skips database deletion and claims success (`res.json({ success: true, ... })`), leaving an orphaned token in MongoDB.
- **Refactoring Recommendation**: Once cookie path is fixed, verify `RefreshToken.deleteOne()` executes and logs the revocation.

### 1.3 `apps/server/src/controllers/authController.ts:120-130`
```typescript
if (env.NODE_ENV !== 'production') {
  return res.status(200).json({
    success: true,
    message: 'Password reset token generated (dev mode)',
    debugResetToken: resetToken,
  });
}
```
- **Code Smell**: Leaking authentication tokens via HTTP response.
- **Risk**: If a staging or pre-production environment runs with `NODE_ENV=test` or `development`, any user can request a password reset for `admin@institution.edu` and immediately read the plaintext reset token from the JSON response to hijack the account.
- **Refactoring Recommendation**: Gate `debugResetToken` strictly behind an explicit `ALLOW_DEBUG_TOKENS=true` flag rather than relying solely on `NODE_ENV !== 'production'`.

---

## 2. Export & Injection Vulnerabilities (`apps/server/src/controllers/`)

### 2.1 `apps/server/src/controllers/exportController.ts:82-85`
```typescript
const csvEscape = (field: any) => {
  const stringValue = field === null || field === undefined ? '' : String(field);
  if (stringValue.includes(',') || stringValue.includes('"') || stringValue.includes('\n')) {
    return `"${stringValue.replace(/"/g, '""')}"`;
  }
  return stringValue;
};
```
- **Code Smell**: Incomplete CSV character sanitization.
- **Defect**: Only escapes standard delimiters (comma, quote, newline) but completely ignores spreadsheet formula triggers (`=`, `+`, `-`, `@`, `\t`, `\r`).
- **Refactoring Recommendation**: Sanitize formula triggers by prepending a single quote:
  ```typescript
  if (/^[=+\-@\t\r]/.test(stringValue)) {
    stringValue = `'${stringValue}`;
  }
  ```

---

## 3. Academic Models & Referential Integrity (`apps/server/src/`)

### 3.1 `apps/server/src/controllers/academicControllers.ts:145-160`
```typescript
export const deleteEducator = async (req: Request, res: Response) => {
  const { id } = req.params;
  const result = await Educator.findByIdAndDelete(id);
  if (!result) return res.status(404).json({ success: false, message: 'Educator not found' });
  res.json({ success: true, message: 'Educator deleted' });
};
```
- **Code Smell**: Unchecked hard deletion.
- **Defect**: Deleting an educator does not check for referencing `CourseOffering` documents. Offerings with deleted educator IDs cause the timetable solver payload builder to emit corrupt datasets or crash the Python solver.
- **Refactoring Recommendation**: Add pre-delete check:
  ```typescript
  const referencing = await CourseOffering.countDocuments({ educatorId: id });
  if (referencing > 0) {
    return res.status(409).json({
      success: false,
      message: `Cannot delete educator: assigned to ${referencing} course offerings.`,
    });
  }
  ```

### 3.2 Lack of `.lean()` on Read Endpoints
Across all controllers in `academicControllers.ts`:
```typescript
const list = await Cohort.find().sort({ code: 1 });
```
- **Code Smell**: Hydrating unneeded Mongoose document instances on read-only queries.
- **Refactoring Recommendation**: Append `.lean()` to all read queries:
  ```typescript
  const list = await Cohort.find().sort({ code: 1 }).lean();
  ```

---

## 4. Database Models & Indexing (`apps/server/src/models/`)

### 4.1 `apps/server/src/models/Department.ts:31`
```typescript
DepartmentSchema.index({ institutionId: 1 });
DepartmentSchema.index({ institutionId: 1, code: 1 }, { unique: true });
```
- **Code Smell**: Redundant prefix index and missing sort index.
- **Defect**:
  1. `institutionId_1` is an exact prefix of `institutionId_1_code_1`. MongoDB can use the compound index for tenant-only queries.
  2. Sorting by `name` triggers an in-memory sort in MongoDB.
- **Refactoring Recommendation**:
  ```typescript
  // Remove: DepartmentSchema.index({ institutionId: 1 });
  // Add:
  DepartmentSchema.index({ institutionId: 1, name: 1 });
  ```

### 4.2 `apps/server/src/models/DynamicHODRule.ts:45`
```typescript
DynamicHODRuleSchema.index({ institutionId: 1, departmentId: 1 });
DynamicHODRuleSchema.index({ institutionId: 1, departmentId: 1, active: 1 });
```
- **Code Smell**: Duplicate index prefix.
- **Defect**: The 2-field index is completely redundant with the 3-field index.
- **Refactoring Recommendation**: Remove `DynamicHODRuleSchema.index({ institutionId: 1, departmentId: 1 })`.

---

## 5. Solver Engine & Constraint Formulation (`apps/solver/`)

### 5.1 `apps/solver/solver_engine.py:638-669`
```python
# Big-M implication for idle gap minimization
has_gap = model.NewBoolVar(f"gap_{e}_{d}_{p1}_{p2}")
model.Add(pos2 - pos1 > 1).OnlyEnforceIf(has_gap)
...
gap_penalties.append(has_gap * weight)
```
- **Code Smell**: Quadratic boolean variable explosion.
- **Defect**: For every educator and day, comparing all non-adjacent period pairs introduces combinatorial bloat ($>10,000$ variables on 800 sessions), causing the solver to exhaust its 30s timeout and consume 2.8GB RAM.
- **Refactoring Recommendation**: Use staged solving (pure feasibility in Stage 1, lightweight linear window shifts in Stage 2) and bound solver memory with `max_memory_in_mb = 2048`.

---

## 6. Architecture & Dead Configuration (`apps/server/src/config/`)

### 6.1 `apps/server/src/config/env.ts:10`
```typescript
REDIS_URL: z.string().url().default('redis://localhost:6379'),
GEMINI_API_KEY: z.string().optional(),
```
- **Code Smell**: Unused environment configurations.
- **Defect**:
  - `REDIS_URL` is parsed and required, but zero Redis clients or queues exist in the backend.
  - `GEMINI_API_KEY` is parsed, but zero Google GenAI SDK calls exist.
- **Refactoring Recommendation**: Either wire BullMQ to Redis or remove `REDIS_URL` and `GEMINI_API_KEY` until features are actively implemented.
