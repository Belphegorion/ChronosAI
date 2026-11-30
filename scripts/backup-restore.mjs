#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const mongodbPath = require.resolve('mongodb', {
  paths: [process.cwd(), path.resolve(process.cwd(), 'apps/server')],
});
const { MongoClient, ObjectId, BSON } = require(mongodbPath);
const EJSON = BSON?.EJSON || require(require.resolve('bson', { paths: [process.cwd(), path.resolve(process.cwd(), 'apps/server')] })).EJSON;

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const eq = token.indexOf('=');
      if (eq !== -1) {
        args[token.slice(2, eq)] = token.slice(eq + 1);
      } else if (argv[i + 1] && !argv[i + 1].startsWith('--')) {
        args[token.slice(2)] = argv[++i];
      } else {
        args[token.slice(2)] = true;
      }
    } else {
      args._.push(token);
    }
  }
  return args;
}

const TENANT_COLLECTIONS = [
  'institutions',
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
];

async function backupDatabase({ uri, outFile, tenantId }) {
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
  await client.connect();
  try {
    const db = client.db();
    const collections = tenantId
      ? TENANT_COLLECTIONS
      : (await db.listCollections().toArray()).map((c) => c.name);

    const payloadCollections = {};
    const counts = {};
    const indexes = {};

    for (const colName of collections) {
      if (colName.startsWith('system.')) continue;
      const col = db.collection(colName);
      const exists = await db.listCollections({ name: colName }).hasNext();
      if (!exists) continue;

      let filter = {};
      if (tenantId) {
        const oid = ObjectId.isValid(tenantId) ? new ObjectId(tenantId) : tenantId;
        filter = colName === 'institutions' ? { _id: oid } : { institutionId: oid };
      }

      const docs = await col.find(filter).toArray();
      const idxSpecs = await col.indexes().catch(() => []);
      payloadCollections[colName] = docs;
      counts[colName] = docs.length;
      indexes[colName] = idxSpecs.filter((idx) => idx.name !== '_id_');
    }

    const bundle = {
      format: 'chronosai-ejson-gzip-v1',
      createdAt: new Date(),
      database: db.databaseName,
      tenantId: tenantId || null,
      counts,
      indexes,
      collections: payloadCollections,
    };

    const serialized = EJSON.stringify(bundle, { relaxed: false });
    const compressed = zlib.gzipSync(Buffer.from(serialized, 'utf8'));
    const sha256 = crypto.createHash('sha256').update(compressed).digest('hex');

    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(outFile, compressed);
    fs.writeFileSync(
      `${outFile}.manifest.json`,
      JSON.stringify(
        {
          file: path.basename(outFile),
          sha256,
          bytes: compressed.length,
          createdAt: new Date().toISOString(),
          database: db.databaseName,
          tenantId: tenantId || null,
          counts,
        },
        null,
        2
      )
    );

    console.log(
      JSON.stringify({
        ok: true,
        action: 'backup',
        file: outFile,
        sha256,
        bytes: compressed.length,
        counts,
      })
    );
  } finally {
    await client.close();
  }
}

async function restoreDatabase({ uri, inFile, drop, tenantId }) {
  const compressed = fs.readFileSync(inFile);
  const manifestPath = `${inFile}.manifest.json`;
  if (fs.existsSync(manifestPath)) {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const actualSha = crypto.createHash('sha256').update(compressed).digest('hex');
    if (manifest.sha256 && actualSha !== manifest.sha256) {
      throw new Error(
        `Backup checksum mismatch: expected ${manifest.sha256}, got ${actualSha}`
      );
    }
  }

  const rawJson = zlib.gunzipSync(compressed).toString('utf8');
  const bundle = EJSON.parse(rawJson, { relaxed: false });
  if (bundle.format !== 'chronosai-ejson-gzip-v1') {
    throw new Error(`Unsupported backup archive format: ${bundle.format}`);
  }

  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
  await client.connect();
  try {
    const db = client.db();
    const restoredCounts = {};

    for (const [colName, docs] of Object.entries(bundle.collections || {})) {
      const col = db.collection(colName);
      if (drop) {
        if (tenantId) {
          const oid = ObjectId.isValid(tenantId) ? new ObjectId(tenantId) : tenantId;
          const filter = colName === 'institutions' ? { _id: oid } : { institutionId: oid };
          await col.deleteMany(filter);
        } else {
          await col.deleteMany({});
        }
      }

      if (Array.isArray(docs) && docs.length > 0) {
        await col.insertMany(docs, { ordered: true });
      }

      const idxSpecs = bundle.indexes?.[colName];
      if (Array.isArray(idxSpecs)) {
        for (const spec of idxSpecs) {
          const { key, v: _v, ns: _ns, ...opts } = spec;
          await col.createIndex(key, opts).catch(() => undefined);
        }
      }

      restoredCounts[colName] = Array.isArray(docs) ? docs.length : 0;
    }

    console.log(
      JSON.stringify({
        ok: true,
        action: 'restore',
        file: inFile,
        database: db.databaseName,
        drop: Boolean(drop),
        restoredCounts,
      })
    );
  } finally {
    await client.close();
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const action = args._[0];
  const uri = args.uri || process.env.MONGODB_URI || 'mongodb://localhost:27017/chronosai_dev';

  if (action === 'backup') {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const defaultName = args.tenant
      ? `tenant_${args.tenant}_${timestamp}.ejson.gz`
      : `chronosai_full_${timestamp}.ejson.gz`;
    const outFile = path.resolve(args.out || path.join('backups', defaultName));
    await backupDatabase({ uri, outFile, tenantId: args.tenant });
  } else if (action === 'restore') {
    if (!args.in) {
      console.error('Usage: node scripts/backup-restore.mjs restore --in=<file> [--uri=...] [--drop] [--tenant=...]');
      process.exit(1);
    }
    await restoreDatabase({
      uri,
      inFile: path.resolve(args.in),
      drop: Boolean(args.drop),
      tenantId: args.tenant,
    });
  } else {
    console.error('Usage: node scripts/backup-restore.mjs <backup|restore> [--uri=...] [--out=...] [--in=...] [--tenant=...] [--drop]');
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('[BackupRestore] Error:', err);
  process.exit(1);
});
