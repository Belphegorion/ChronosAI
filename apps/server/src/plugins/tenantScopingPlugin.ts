import { Schema, Types } from 'mongoose';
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

  // 2. Query hooks: automatically inject institutionId into query filter (fail-closed if context missing)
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
      } else {
        // Fail-closed defense: prevent cross-tenant data leakage if query executes outside tenant context
        throw new Error(
          `Tenant context missing: Query operation '${op}' attempted on tenant-scoped model without active TenantContext or explicit skipTenantScoping.`
        );
      }
    });
  }

  // 3. Aggregation hook: prefix pipeline with $match on institutionId
  schema.pre('aggregate', function (this: any) {
    const options = this.options || {};
    if (options.skipTenantScoping) {
      return;
    }

    const currentTenant = TenantContext.getTenantId();
    if (!currentTenant) {
      throw new Error(
        'Tenant context missing: Aggregation operation attempted on tenant-scoped model without active TenantContext or explicit skipTenantScoping.'
      );
    }

    this.pipeline().unshift({
      $match: {
        institutionId: new Types.ObjectId(currentTenant),
      },
    });
  });

  // 4. Pre-validate hook: enforce institutionId from TenantContext unconditionally (prevents tenant spoofing)
  schema.pre('validate', function (this: any) {
    const options = (this.$__?.options || {}) as TenantScopingOptions;
    if (options.skipTenantScoping) {
      return;
    }

    const currentTenant = TenantContext.getTenantId();
    if (currentTenant) {
      this.institutionId = currentTenant;
    }
  });

  // 5. Pre-save hook: enforce institutionId from TenantContext unconditionally
  schema.pre('save', function (this: any) {
    const options = (this.$__?.options || {}) as TenantScopingOptions;
    if (options.skipTenantScoping) {
      return;
    }

    const currentTenant = TenantContext.getTenantId();
    if (currentTenant) {
      this.institutionId = currentTenant;
    }
  });

  // 6. Pre-insertMany hook: enforce institutionId on batch inserted records
  (schema.pre as any)('insertMany', function (...args: any[]) {
    const docs = Array.isArray(args[0]) ? args[0] : (Array.isArray(args[1]) ? args[1] : null);
    const rawOptions = (Array.isArray(args[0]) ? args[1] : (Array.isArray(args[1]) ? args[2] : null)) || {};
    const next = typeof args[args.length - 1] === 'function' ? args[args.length - 1] : null;

    if (rawOptions.skipTenantScoping) {
      if (next) next();
      return;
    }

    const currentTenant = TenantContext.getTenantId();
    if (currentTenant && docs) {
      for (const doc of docs) {
        doc.institutionId = currentTenant;
      }
    }

    if (next) {
      next();
    }
  });
}
