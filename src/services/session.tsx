import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { apiFor, auth, MODE, type Api } from './backend';
import type { SessionInfo, Role } from '@/core/gateway/gateway';

// ТЗ 10: токен сессии — в Keychain (iOS) / Keystore (Android) через expo-secure-store.
const KEY = 'mydoc.session';
const store = {
  get: async () => (Platform.OS === 'web' ? globalThis.localStorage?.getItem(KEY) ?? null : SecureStore.getItemAsync(KEY)),
  set: async (v: string) => (Platform.OS === 'web' ? globalThis.localStorage?.setItem(KEY, v) : SecureStore.setItemAsync(KEY, v)),
  del: async () => (Platform.OS === 'web' ? globalThis.localStorage?.removeItem(KEY) : SecureStore.deleteItemAsync(KEY)),
};

type Ctx = {
  ready: boolean;
  session: SessionInfo | null;
  api: Api | null;
  /** выбранный филиал: отдельно для роли пациента и врача — данные клиник не смешиваются */
  branch: Record<Role, number | null>;
  setBranch: (role: Role, id: number) => void;
  signIn: (s: SessionInfo) => Promise<void>;
  signOut: () => Promise<void>;
  switchRole: (r: Role) => Promise<void>;
  /** вызывается при 401 — истёкшая сессия возвращает на экран входа */
  expire: () => void;
};

const SessionCtx = createContext<Ctx | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [branch, setBranchState] = useState<Record<Role, number | null>>({ patient: null, doctor: null });

  useEffect(() => {
    (async () => {
      // В демо-режиме сессии живут в памяти — восстанавливать нечего.
      if (MODE === 'gateway') {
        const token = await store.get();
        if (token) {
          try {
            setSession(await apiFor(token).me());
          } catch {
            await store.del();
          }
        }
      }
      setReady(true);
    })();
  }, []);

  const api = useMemo(() => (session ? apiFor(session.token) : null), [session]);

  const signIn = useCallback(async (s: SessionInfo) => {
    if (MODE === 'gateway') await store.set(s.token);
    setBranchState({ patient: null, doctor: s.doctor?.branchIds[0] ?? null });
    setSession(s);
  }, []);

  const signOut = useCallback(async () => {
    if (session) await apiFor(session.token).logout().catch(() => undefined);
    await store.del();
    setSession(null);
  }, [session]);

  const switchRole = useCallback(
    async (r: Role) => {
      if (!session) return;
      setSession(await apiFor(session.token).switchRole(r));
    },
    [session],
  );

  const expire = useCallback(() => {
    store.del();
    setSession(null);
  }, []);

  const setBranch = useCallback((role: Role, id: number) => setBranchState((b) => ({ ...b, [role]: id })), []);

  return <SessionCtx.Provider value={{ ready, session, api, branch, setBranch, signIn, signOut, switchRole, expire }}>{children}</SessionCtx.Provider>;
}

export function useSession() {
  const c = useContext(SessionCtx);
  if (!c) throw new Error('SessionProvider missing');
  return c;
}

/** api текущей сессии; экраны внутри кабинетов всегда под сессией */
export function useApi() {
  const { api } = useSession();
  return api!;
}
