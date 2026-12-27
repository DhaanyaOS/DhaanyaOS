import { useEffect, useState } from 'react';
import { getCurrentBusiness, peekCachedCurrentBusiness } from '../../lib/api';

export function useCurrentAdminRole() {
  const cached = peekCachedCurrentBusiness()?.platformAdmin?.role ?? null;
  const [role, setRole] = useState<'SUPER_ADMIN' | 'PLATFORM_ADMIN' | null>(cached);

  useEffect(() => {
    getCurrentBusiness()
      .then((res) => {
        if (res?.platformAdmin?.role) {
          setRole(res.platformAdmin.role);
        }
      })
      .catch(() => {
        // Guarded upstream
      });
  }, []);

  return {
    role,
    isSuperAdmin: role === 'SUPER_ADMIN',
  };
}
