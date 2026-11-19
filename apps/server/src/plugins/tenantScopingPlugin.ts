import { Schema } from 'mongoose';
import { TenantContext } from '../tenancy/tenantContext.js';

export interface TenantScopingOptions {
  skipTenantScoping?: boolean;
}

export function tenantScopingPlugin(schema: Schema) {
  // 1. Ensure institutionId exists on the schema if not already defined
  if (!schema.path('institutionId')) {
    schema.add({
      institutionId: {
        type: Schema.Types.ObjectId,
        ref: 'Institution',
        required: true,
        index: true,
      },
    });
  }

  // 2. Query hooks: automatically inject institutionId into query filter
  const queryOps = [
    'find',
    'findOne',
    'findOneAndUpdate',
    'findOneAndDelete',
    'findOneAndReplace',
    'countDocuments',
    'deleteMany',
    'deleteOne',
    'updateMany',
    'updateOne',
    'replaceOne',
    'distinct',
  ] as const;

  for (const op of queryOps) {
    schema.pre(op, function (this: any) {
      const options = this.getOptions?.() || {};
      if (options.skipTenantScoping) {
        return;
      }

      const currentTenant = TenantContext.getTenantId();
      if (currentTenant) {
        this.where({ institutionId: currentTenant });
      }
    });
  }

  // 3. Pre-validate hook: populate institutionId from TenantContext if missing before required validation
  schema.pre('validate', function (this: any) {
    const currentTenant = TenantContext.getTenantId();
    if (currentTenant && !this.institutionId) {
      this.institutionId = currentTenant;
    }
  });

  // 4. Pre-save hook: ensure institutionId is stamped on the document
  schema.pre('save', function (this: any) {
    const currentTenant = TenantContext.getTenantId();
    if (currentTenant && !this.institutionId) {
      this.institutionId = currentTenant;
    }
  });

  // 5. Pre-insertMany hook: stamp institutionId on batch inserted records
  (schema.pre as any)('insertMany', function (...args: any[]) {
    const currentTenant = TenantContext.getTenantId();
    const docs = Array.isArray(args[0]) ? args[0] : (Array.isArray(args[1]) ? args[1] : null);
    const next = typeof args[0] === 'function' ? args[0] : (typeof args[args.length - 1] === 'function' ? args[args.length - 1] : null);

    if (currentTenant && docs) {
      for (const doc of docs) {
        if (!doc.institutionId) {
          doc.institutionId = currentTenant;
        }
      }
    }

    if (next) {
      next();
    }
  });
}
