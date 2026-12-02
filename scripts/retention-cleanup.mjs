#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const mongodbPath = require.resolve('mongodb', {
  paths: [process.cwd(), path.resolve(process.cwd(), 'apps/server')],
});
const { MongoClient, ObjectId } = require(mongodbPath);

function parseArgs(argv) {
  const args = {};
  for (const token of argv) {
    if (token.startsWith('--')) {
      const eq = token.indexOf('=');
      if (eq !== -1) args[token.slice(2, eq)] = token.slice(eq + 1);
      else args[token.slice(2)] = true;
    }
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const uri = args.uri || process.env.MONGODB_URI || 'mongodb://localhost:27017/chronosai_dev';
  const retentionDays = Math.max(1, Number(args['retention-days'] || 90));
  const tmpHours = Math.max(1, Number(args['tmp-hours'] || 24));
  const dryRun = Boolean(args['dry-run']);

  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
  await client.connect();

  const summary = {
    dryRun,
    expiredDemosPurged: 0,
    oldGenerationRunsDeleted: 0,
    expiredSolverJobsDeleted: 0,
    oldExportsDeleted: 0,
    orphanedLogosDeleted: 0,
  };

  try {
    const db = client.db();
    const now = new Date();

    // 1. Purge expired demo institutions and child collections
    const expiredInsts = await db
      .collection('institutions')
      .find({ isDemo: true, expiresAt: { $lte: now } })
      .toArray();
    for (const inst of expiredInsts) {
      summary.expiredDemosPurged++;
      if (!dryRun) {
        const instId = inst._id;
        const demoImportDocs = await db
          .collection('importsessions')
          .find({ institutionId: instId, storagePath: { $type: 'string' } })
          .toArray();
        for (const imp of demoImportDocs) {
          if (imp.storagePath && fs.existsSync(imp.storagePath)) {
            fs.unlinkSync(imp.storagePath);
          }
        }
        for (const colName of [
          'users',
          'refreshtokens',
          'departments',
          'programs',
          'cohorts',
          'studentgroups',
          'venuetypes',
          'venues',
          'educators',
          'courses',
          'electivebaskets',
          'courseofferings',
          'dynamichodrules',
          'timetables',
          'timetableslots',
          'generationruns',
          'solverjobs',
          'aiconstraintaudits',
          'auditlogs',
          'academicyears',
          'terms',
          'calendarevents',
          'calendardayexceptions',
          'examtimetables',
          'importsessions',
          'importissues',
        ]) {
          await db.collection(colName).deleteMany({ institutionId: instId });
        }
        await db.collection('institutions').deleteOne({ _id: instId });
      }
    }

    // 2. Purge old GenerationRun documents (> retentionDays) NOT referenced by active/published timetables
    const cutoffDate = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
    const activeRunIds = await db
      .collection('timetables')
      .distinct('generationRunId', { generationRunId: { $ne: null } });
    const runFilter = {
      createdAt: { $lt: cutoffDate },
      _id: { $nin: activeRunIds },
    };
    if (dryRun) {
      summary.oldGenerationRunsDeleted = await db.collection('generationruns').countDocuments(runFilter);
    } else {
      const runDel = await db.collection('generationruns').deleteMany(runFilter);
      summary.oldGenerationRunsDeleted = runDel.deletedCount || 0;
    }

    // 3. Purge expired SolverJobs past expiresAt
    const jobFilter = { expiresAt: { $lte: now } };
    if (dryRun) {
      summary.expiredSolverJobsDeleted = await db.collection('solverjobs').countDocuments(jobFilter);
    } else {
      const jobDel = await db.collection('solverjobs').deleteMany(jobFilter);
      summary.expiredSolverJobsDeleted = jobDel.deletedCount || 0;
    }

    // 4. Clean stale temporary export files
    const tmpExportDir = path.resolve(args['export-tmp-dir'] || 'tmp/exports');
    const tmpCutoffMs = Date.now() - tmpHours * 60 * 60 * 1000;
    if (fs.existsSync(tmpExportDir)) {
      for (const entry of fs.readdirSync(tmpExportDir)) {
        const full = path.join(tmpExportDir, entry);
        const stat = fs.statSync(full);
        if (stat.isFile() && stat.mtimeMs < tmpCutoffMs) {
          summary.oldExportsDeleted++;
          if (!dryRun) fs.unlinkSync(full);
        }
      }
    }

    // 5. Clean unreferenced uploaded logo files in uploads/logos (older than 24h)
    const uploadDir = path.resolve(args['upload-dir'] || 'uploads/logos');
    if (fs.existsSync(uploadDir)) {
      const referencedUrls = await db
        .collection('institutions')
        .distinct('logoUrl', { logoUrl: { $type: 'string' } });
      const referencedFilenames = new Set(
        referencedUrls.map((u) => path.basename(String(u).split('?')[0]))
      );
      for (const entry of fs.readdirSync(uploadDir)) {
        if (referencedFilenames.has(entry)) continue;
        const full = path.join(uploadDir, entry);
        const stat = fs.statSync(full);
        if (stat.isFile() && stat.mtimeMs < tmpCutoffMs) {
          summary.orphanedLogosDeleted++;
          if (!dryRun) fs.unlinkSync(full);
        }
      }
    }

    // 6. Clean expired uploaded timetable import source files outside web root
    const expiredImports = await db
      .collection('importsessions')
      .find({ retentionExpiresAt: { $lte: now }, storagePath: { $type: 'string' } })
      .toArray();
    summary.expiredImportsPurged = 0;
    for (const imp of expiredImports) {
      if (imp.storagePath && fs.existsSync(imp.storagePath)) {
        summary.expiredImportsPurged++;
        if (!dryRun) {
          fs.unlinkSync(imp.storagePath);
          await db.collection('importsessions').updateOne(
            { _id: imp._id },
            { $unset: { storagePath: '', parsedWorkbook: '' } }
          );
        }
      }
    }

    console.log(JSON.stringify({ ok: true, summary }, null, 2));
  } finally {
    await client.close();
  }
}

main().catch((err) => {
  console.error('[RetentionCleanup] Failed:', err);
  process.exit(1);
});
