import { useCallback, useEffect, useState } from "react";
import { api, onVaultChanged, onVaultLocked } from "../lib/api";
import type { VaultItem, VaultItemPatch, VaultStatus } from "../lib/types";

const EMPTY_STATUS: VaultStatus = {
  exists: false,
  unlocked: false,
  itemCount: 0,
  trashCount: 0,
};

export function useVault(enabled = true) {
  const [status, setStatus] = useState<VaultStatus>(EMPTY_STATUS);
  const [items, setItems] = useState<VaultItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  const reload = useCallback(async () => {
    if (!enabled) return;
    try {
      const st = await api.vaultStatus();
      setStatus(st);
      if (st.unlocked) {
        const list = await api.vaultListItems();
        setItems(list);
      } else {
        setItems([]);
      }
    } catch (err) {
      console.error("Vault reload failed", err);
    } finally {
      setLoaded(true);
    }
  }, [enabled]);

  useEffect(() => {
    if (!enabled) {
      setItems([]);
      return;
    }
    void reload();
    const offChanged = onVaultChanged(() => {
      void reload();
    });
    const offLocked = onVaultLocked(() => {
      setItems([]);
      void reload();
    });
    return () => {
      offChanged();
      offLocked();
    };
  }, [enabled, reload]);

  // Lock when the app window is hidden/minimized. Backend auto-lock emits events,
  // so no polling timer is needed (saves background CPU/IPC).
  useEffect(() => {
    if (!enabled) return;
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        void api.vaultLock().catch(() => {});
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [enabled]);

  const run = useCallback(
    async <T,>(fn: () => Promise<T>): Promise<T | null> => {
      setBusy(true);
      setError(null);
      try {
        const res = await fn();
        await reload();
        return res;
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        return null;
      } finally {
        setBusy(false);
      }
    },
    [reload],
  );

  const setup = useCallback(
    async (passphrase: string) => (await run(() => api.vaultSetup(passphrase))) !== null,
    [run],
  );

  const unlock = useCallback(
    async (passphrase: string) => (await run(() => api.vaultUnlock(passphrase))) !== null,
    [run],
  );

  const lock = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      await api.vaultLock();
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }, [reload]);

  const changePassphrase = useCallback(
    async (currentPassphrase: string, newPassphrase: string) =>
      (await run(() => api.vaultChangePassphrase(currentPassphrase, newPassphrase))) !== null,
    [run],
  );

  const destroy = useCallback(
    async (passphrase: string) => (await run(() => api.vaultDestroy(passphrase))) !== null,
    [run],
  );

  const createItem = useCallback(
    (input: {
      text: string;
      kind?: VaultItem["kind"];
      title?: string;
      tags?: string[];
      note?: string;
    }) => run(() => api.vaultCreateItem(input)),
    [run],
  );

  const updateItem = useCallback(
    (id: string, patch: VaultItemPatch) => run(() => api.vaultUpdateItem(id, patch)),
    [run],
  );

  const setPinned = useCallback(
    async (id: string, pinned: boolean) =>
      (await run(() => api.vaultSetPinned(id, pinned))) !== null,
    [run],
  );

  const trash = useCallback(
    async (id: string) => (await run(() => api.vaultTrash(id))) !== null,
    [run],
  );

  const restore = useCallback(
    async (id: string) => (await run(() => api.vaultRestore(id))) !== null,
    [run],
  );

  const purge = useCallback(
    async (id: string) => (await run(() => api.vaultPurge(id))) !== null,
    [run],
  );

  const emptyTrash = useCallback(
    async () => (await run(() => api.vaultEmptyTrash())) !== null,
    [run],
  );

  const moveClip = useCallback(
    async (clipId: string) => (await run(() => api.vaultMoveClip(clipId))) !== null,
    [run],
  );

  const pasteItem = useCallback(
    async (id: string, plain = false, auto = true) => {
      setError(null);
      try {
        await api.vaultPasteItem(id, plain, auto);
        return true;
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        return false;
      }
    },
    [],
  );

  return {
    status,
    items,
    busy,
    error,
    loaded,
    clearError: () => setError(null),
    reload,
    setup,
    unlock,
    lock,
    changePassphrase,
    destroy,
    createItem,
    updateItem,
    setPinned,
    trash,
    restore,
    purge,
    emptyTrash,
    moveClip,
    pasteItem,
  };
}

export type VaultApi = ReturnType<typeof useVault>;
