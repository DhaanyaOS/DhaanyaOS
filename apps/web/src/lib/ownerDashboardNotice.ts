const STORAGE_KEY_PREFIX = 'dhaanyaos:owner-dashboard-setup-notice:';

const getStorageKey = (userId: string): string => `${STORAGE_KEY_PREFIX}${userId}`;

export const markOwnerDashboardNoticePending = (userId: string): void => {
  try {
    localStorage.setItem(getStorageKey(userId), 'pending');
  } catch (error) {
    console.warn('[Onboarding] Could not persist owner dashboard notice:', error);
  }
};

export const consumeOwnerDashboardNotice = (userId: string): boolean => {
  try {
    const key = getStorageKey(userId);
    if (localStorage.getItem(key) !== 'pending') {
      return false;
    }

    localStorage.removeItem(key);
    return true;
  } catch (error) {
    console.warn('[Workspace] Could not read owner dashboard notice:', error);
    return false;
  }
};
