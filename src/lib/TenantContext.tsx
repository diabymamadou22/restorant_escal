import React, { createContext, useContext } from 'react';

const TenantContext = createContext<string | null>(null);

export const TenantProvider: React.FC<{
  tenantId: string | null;
  children: React.ReactNode;
}> = ({ tenantId, children }) => (
  <TenantContext.Provider value={tenantId}>{children}</TenantContext.Provider>
);

export function useTenantId(): string | null {
  return useContext(TenantContext);
}
