import { AsyncLocalStorage } from 'node:async_hooks';

export interface TenantStore {
  institutionId: string;
}

const tenantStorage = new AsyncLocalStorage<TenantStore>();

export const TenantContext = {
  getTenantId(): string | undefined {
    const store = tenantStorage.getStore();
    return store?.institutionId;
  },

  getStore(): TenantStore | undefined {
    return tenantStorage.getStore();
  },

  run<T>(institutionId: string, fn: () => T): T {
    return tenantStorage.run({ institutionId }, fn);
  },
};
