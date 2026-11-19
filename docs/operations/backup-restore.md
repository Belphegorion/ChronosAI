# ChronosAI Database Backup & Disaster Recovery Guide

**Status**: PRODUCTION SPECIFICATION  
**Scope**: MongoDB 7.0 Cluster, Automated Snapshots, Point-in-Time Recovery, and Tenant-Isolated Exports  

---

## 1. Overview & Retention Policies

ChronosAI enforces a multi-tiered disaster recovery strategy:
- **Global Cluster Backups**: Complete snapshot of all institutional collections and schemas.
- **Tenant-Isolated Exports**: Regulatory compliance (`GDPR`, `FERPA`) allowing independent archival, data migration, and tenant offboarding without touching neighbouring institutional partitions.
- **Automated Retention Schedules**:
  - Daily snapshots retained for 30 days.
  - Weekly archives retained for 12 weeks.
  - Monthly regulatory snapshots retained for 7 years.

---

## 2. Automated Full-Cluster Backup (`mongodump`)

### 2.1 Complete Database Dump
Execute `mongodump` against the MongoDB replica set or standalone instance:

```bash
# Archive compressed full cluster snapshot with timestamp
TIMESTAMP=$(date +"%Y%m%d_%H%M%S")
BACKUP_DIR="/var/backups/chronosai"
mkdir -p "${BACKUP_DIR}"

mongodump \
  --uri="${MONGODB_URI}" \
  --gzip \
  --archive="${BACKUP_DIR}/chronosai_full_${TIMESTAMP}.gz"
```

### 2.2 Docker Production Environment Dump
When running inside the `docker-compose.prod.yml` network:

```bash
docker exec -i chronosai-mongo mongodump \
  --db=chronosai_prod \
  --gzip \
  --archive > ./backups/chronosai_prod_$(date +%Y%m%d_%H%M%S).gz
```

---

## 3. Tenant-Isolated Backup & Export

In a multi-tenant university SaaS architecture, extracting or restoring single-tenant records must strictly maintain data sovereignty. All tenant-scoped collections (`users`, `departments`, `programs`, `cohorts`, `venues`, `educators`, `courses`, `courseofferings`, `dynamichodrules`, `timetables`, `auditlogs`, `refreshtokens`) index `institutionId`.

### 3.1 Targeted Tenant Export Script
To export all records belonging exclusively to institution `673f4400e9a1123456789abc`:

```bash
TENANT_ID="673f4400e9a1123456789abc"
OUTPUT_DIR="./exports/tenant_${TENANT_ID}_$(date +%Y%m%d)"
mkdir -p "${OUTPUT_DIR}"

COLLECTIONS=(
  "institutions"
  "users"
  "departments"
  "programs"
  "cohorts"
  "studentgroups"
  "venuetypes"
  "venues"
  "educators"
  "courses"
  "electivebaskets"
  "courseofferings"
  "dynamichodrules"
  "timetables"
  "auditlogs"
)

# Export root institution record (Extended JSON format {"$oid": "..."} or legacy '{"_id": ObjectId("...")}')
mongodump \
  --uri="${MONGODB_URI}" \
  --collection="institutions" \
  --query="{\"_id\": {\"\$oid\": \"${TENANT_ID}\"}}" \
  --out="${OUTPUT_DIR}"

# Export tenant-scoped collections
for col in "${COLLECTIONS[@]:1}"; do
  echo "Exporting tenant partition: ${col}..."
  mongodump \
    --uri="${MONGODB_URI}" \
    --collection="${col}" \
    --query="{\"institutionId\": {\"\$oid\": \"${TENANT_ID}\"}}" \
    --out="${OUTPUT_DIR}"
done

tar -czvf "tenant_${TENANT_ID}_export.tar.gz" -C "${OUTPUT_DIR}" .
rm -rf "${OUTPUT_DIR}"
echo "Tenant export completed: tenant_${TENANT_ID}_export.tar.gz"
```

> **Query Syntax Note**: MongoDB CLI `mongodump` accepts canonical Extended JSON v2 format (`{"institutionId": {"$oid": "<tenant_id>"}}`) as well as shell-compatible format (`{"institutionId": ObjectId("<tenant_id>")}`). Both ensure strict single-tenant data isolation.

---

## 4. Disaster Recovery & Restoration Procedures (`mongorestore`)

### 4.1 Full-Cluster Restoration
Restores an archived snapshot into a fresh or recovered instance:

```bash
# Standard URI restore with index reconstruction
mongorestore \
  --uri="${MONGODB_URI}" \
  --gzip \
  --archive="/var/backups/chronosai/chronosai_full_20261120_030000.gz" \
  --drop
```

> **Warning**: The `--drop` flag removes existing collections before restoring. Never execute `--drop` in a production environment without verified backup confirmation.

### 4.2 Docker Restoration Command
```bash
cat ./backups/chronosai_prod_20261120_030000.gz | \
  docker exec -i chronosai-mongo mongorestore \
    --db=chronosai_prod \
    --gzip \
    --archive
```

### 4.3 Tenant-Specific Selective Restore
Restores an exported tenant without affecting existing institutions:

```bash
mongorestore \
  --uri="${MONGODB_URI}" \
  --dir="./exports/tenant_673f4400e9a1123456789abc" \
  --noIndexRestore
```

After restoring documents, reconnect to the ChronosAI API or trigger indexing via Mongoose startup to verify compound tenant indexes (`{ institutionId: 1, ... }`).

---

## 5. Verification & Integrity Checklist

Following any restoration procedure:
1. **Health Verification**: Check `GET /health` returns `200 OK` with `"services": { "server": "healthy" }`.
2. **Tenant Scoping Check**: Run integration test suite (`npm test --workspace=@chronosai/server tests/idor.test.ts`) to ensure fail-closed query scoping.
3. **Audit Log Continuity**: Assert previous audit logs exist with valid timestamps:
   ```bash
   mongosh "${MONGODB_URI}" --eval 'db.auditlogs.find().sort({timestamp: -1}).limit(5)'
   ```
4. **Active Timetable Sanity**: Check `GET /api/timetables/active` returns published sessions without missing relational references.
