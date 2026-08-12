import { getSession, onAuthStateChange } from './auth.js';
import { getMyProfile } from './api/perfiles.js';
import { setState } from './state.js';

export async function refreshSession() {
  const session = await getSession();
  setState({ session });

  if (!session) {
    setState({ profile: null });
    return;
  }

  try {
    const profile = await getMyProfile();
    setState({ profile });
  } catch {
    setState({ profile: null });
  }
}

export function watchSession(onChange) {
  return onAuthStateChange(async () => {
    await refreshSession();
    onChange?.();
  });
}
