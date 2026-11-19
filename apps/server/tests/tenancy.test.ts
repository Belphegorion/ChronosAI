import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import mongoose, { Schema, model } from 'mongoose';
import { TenantContext } from '../src/tenancy/tenantContext.js';
import { tenantScopingPlugin } from '../src/plugins/tenantScopingPlugin.js';

interface ITestDoc {
  institutionId?: mongoose.Types.ObjectId;
  name: string;
}

const TestSchema = new Schema<ITestDoc>({
  name: { type: String, required: true },
});
TestSchema.plugin(tenantScopingPlugin);
const TestModel = model<ITestDoc>('TenancyTestDoc', TestSchema);

describe('Multi-Tenancy Scoping Plugin & AsyncLocalStorage', () => {
  const tenantA = new mongoose.Types.ObjectId().toString();
  const tenantB = new mongoose.Types.ObjectId().toString();

  beforeAll(async () => {
    const mongoUri = process.env.MONGODB_URI || 'mongodb://localhost:27017/chronosai_test_tenancy';
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(mongoUri);
    }
  });

  afterAll(async () => {
    await TestModel.deleteMany({}).setOptions({ skipTenantScoping: true });
    await mongoose.disconnect();
  });

  beforeEach(async () => {
    await TestModel.deleteMany({}).setOptions({ skipTenantScoping: true });
  });

  it('automatically stamps institutionId from TenantContext on save', async () => {
    await TenantContext.run(tenantA, async () => {
      const doc = new TestModel({ name: 'Classroom 101' });
      await doc.save();
      expect(doc.institutionId?.toString()).toBe(tenantA);
    });
  });

  it('automatically scopes find queries to the active tenant', async () => {
    // Create doc in Tenant A
    await TenantContext.run(tenantA, async () => {
      await TestModel.create({ name: 'Doc for A' });
    });

    // Create doc in Tenant B
    await TenantContext.run(tenantB, async () => {
      await TestModel.create({ name: 'Doc for B' });
    });

    // Query in Tenant A scope
    await TenantContext.run(tenantA, async () => {
      const docs = await TestModel.find({});
      expect(docs).toHaveLength(1);
      expect(docs[0].name).toBe('Doc for A');
      expect(docs[0].institutionId?.toString()).toBe(tenantA);

      const count = await TestModel.countDocuments({});
      expect(count).toBe(1);

      const single = await TestModel.findOne({ name: 'Doc for B' });
      expect(single).toBeNull();
    });

    // Query in Tenant B scope
    await TenantContext.run(tenantB, async () => {
      const docs = await TestModel.find({});
      expect(docs).toHaveLength(1);
      expect(docs[0].name).toBe('Doc for B');
      expect(docs[0].institutionId?.toString()).toBe(tenantB);
    });
  });

  it('prevents update and delete operations across tenant boundaries', async () => {
    await TenantContext.run(tenantA, async () => {
      await TestModel.create({ name: 'Tenant A Resource' });
    });

    // Tenant B attempts to update Tenant A's document
    await TenantContext.run(tenantB, async () => {
      const updateResult = await TestModel.updateOne(
        { name: 'Tenant A Resource' },
        { name: 'Hacked by Tenant B' }
      );
      expect(updateResult.matchedCount).toBe(0);

      const deleteResult = await TestModel.deleteOne({ name: 'Tenant A Resource' });
      expect(deleteResult.deletedCount).toBe(0);
    });

    // Verify Tenant A's resource was untouched
    await TenantContext.run(tenantA, async () => {
      const doc = await TestModel.findOne({ name: 'Tenant A Resource' });
      expect(doc).not.toBeNull();
      expect(doc?.name).toBe('Tenant A Resource');
    });
  });

  it('allows cross-tenant queries when skipTenantScoping option is explicitly set', async () => {
    await TenantContext.run(tenantA, async () => {
      await TestModel.create({ name: 'Doc A' });
    });
    await TenantContext.run(tenantB, async () => {
      await TestModel.create({ name: 'Doc B' });
    });

    await TenantContext.run(tenantA, async () => {
      const allDocs = await TestModel.find({}).setOptions({ skipTenantScoping: true });
      expect(allDocs).toHaveLength(2);
    });
  });

  it('stamps institutionId on batch insertMany operations', async () => {
    await TenantContext.run(tenantA, async () => {
      await TestModel.insertMany([
        { name: 'Batch 1' },
        { name: 'Batch 2' },
      ]);

      const docs = await TestModel.find({});
      expect(docs).toHaveLength(2);
      expect(docs[0].institutionId?.toString()).toBe(tenantA);
      expect(docs[1].institutionId?.toString()).toBe(tenantA);
    });
  });

  it('prevents tenant spoofing: active tenant overrides client-supplied institutionId on save and insertMany', async () => {
    await TenantContext.run(tenantA, async () => {
      // Malicious attempt to save record stamped with Tenant B's id
      const spoofedDoc = new TestModel({
        name: 'Spoofed Doc',
        institutionId: new mongoose.Types.ObjectId(tenantB),
      });
      await spoofedDoc.save();

      // Plugin must have overwritten institutionId with active tenantA
      expect(spoofedDoc.institutionId?.toString()).toBe(tenantA);

      // Malicious attempt via batch insertMany
      const batchResult = await TestModel.insertMany([
        { name: 'Spoofed Batch 1', institutionId: new mongoose.Types.ObjectId(tenantB) },
      ]);
      expect(batchResult[0].institutionId?.toString()).toBe(tenantA);
    });
  });

  it('fails closed and throws error when querying tenant-scoped model without TenantContext or skipTenantScoping', async () => {
    // Attempting query outside TenantContext without skipTenantScoping must fail closed
    await expect(TestModel.find({})).rejects.toThrowError(
      /Tenant context missing: Query operation 'find' attempted on tenant-scoped model/
    );
  });

  it('automatically scopes aggregation pipelines to the active tenant', async () => {
    await TenantContext.run(tenantA, async () => {
      await TestModel.create({ name: 'Agg Doc A1' });
      await TestModel.create({ name: 'Agg Doc A2' });
    });
    await TenantContext.run(tenantB, async () => {
      await TestModel.create({ name: 'Agg Doc B1' });
    });

    await TenantContext.run(tenantA, async () => {
      const results = await TestModel.aggregate([
        { $project: { name: 1, institutionId: 1 } },
      ]);

      expect(results).toHaveLength(2);
      expect(results.every((r) => r.institutionId.toString() === tenantA)).toBe(true);
    });
  });
});
