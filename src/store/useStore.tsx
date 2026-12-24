import { ComponentType, memo, ReactNode } from 'react';
import { useAppStore } from './useAppStore';
import { StoreBridge, useStoreBus } from './StoreBridge';

export type AppStore = ReturnType<typeof useAppStore>;

// Runs the one app store and makes it available to useStore() below it
// (see StoreBridge.tsx for how redraws are limited).
export function AppStoreProvider({ children }: { children: ReactNode }) {
  const store = useAppStore();
  return <StoreBridge store={store}>{children}</StoreBridge>;
}

// The app store, for any component under AppStoreProvider. The component
// redraws only when a field it (or a child it passes `store` to) has read
// changes.
export function useStore(): AppStore {
  return useStoreBus<AppStore>();
}

// A screen that subscribes to the store on its own instead of taking it
// from its parent: redrawn only when the fields it uses change, or when its
// other props do (memo), not on every store change seen higher up.
export function withOwnStore<P extends { store: AppStore }>(Screen: ComponentType<P>) {
  const Connected = (props: Omit<P, 'store'>) => {
    const store = useStore();
    return <Screen {...(props as P)} store={store} />;
  };
  return memo(Connected);
}

// For a tab used inside a screen: same as withOwnStore, but it still
// accepts (and ignores) a `store` prop, so call sites don't change. Its
// fields are then tracked by the tab itself, not by the screen around it,
// e.g. chat messages only redraw the Chat tab.
export function ownStore<P extends { store: AppStore }>(Tab: ComponentType<P>) {
  const Connected = (props: Omit<P, 'store'> & { store?: AppStore }) => {
    const store = useStore();
    return <Tab {...(props as unknown as P)} store={store} />;
  };
  return memo(Connected, (a, b) => {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    keys.delete('store');
    for (const k of keys) {
      if (!Object.is((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])) return false;
    }
    return true;
  });
}
