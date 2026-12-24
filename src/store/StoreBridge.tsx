import { createContext, ReactNode, useContext, useLayoutEffect, useReducer, useRef } from 'react';

// Selective redraws for the app store (audit: "one big store object is
// rebuilt on every change and passed to every screen").
//
// useAppStore() still runs in one place, but its result goes into a small
// "bus" instead of straight down as a prop. Each component that calls
// useStore() gets a stand-in for the store that remembers which fields it
// (and anything it passes the stand-in to) actually read. When the store
// changes, only components whose read fields changed are redrawn, e.g. a
// new chat message no longer redraws the Ops Logs screen, and a log
// update no longer redraws Chat.
//
// - Functions (actions) come back as stable wrappers that always call the
//   newest version, so passing them around never causes a redraw.
// - Reads always return the newest value, also inside event handlers.
// - Fields are tracked from their first read on and never dropped, which
//   errs on the side of redrawing.

interface Bus<S> {
  current: S;
  listeners: Set<() => void>;
}

const BusContext = createContext<Bus<object> | null>(null);

export function StoreBridge<S extends object>({ store, children }: { store: S; children: ReactNode }) {
  const bus = useRef<Bus<S> | null>(null);
  if (!bus.current) bus.current = { current: store, listeners: new Set() };
  bus.current.current = store;
  // After every store change, tell each subscriber to compare what it read.
  useLayoutEffect(() => {
    bus.current!.listeners.forEach((check) => check());
  });
  // `children` is created by our parent, which doesn't redraw when the
  // store changes, so React leaves the tree below alone unless a
  // subscriber asks to redraw.
  return <BusContext.Provider value={bus.current as Bus<object>}>{children}</BusContext.Provider>;
}

export function useStoreBus<S extends object>(): S {
  const bus = useContext(BusContext) as Bus<S> | null;
  if (!bus) throw new Error('useStore() needs <StoreBridge> above it');
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const seen = useRef(new Map<PropertyKey, unknown>());
  const wrappers = useRef(new Map<PropertyKey, (...args: unknown[]) => unknown>());

  useLayoutEffect(() => {
    const check = () => {
      const now = bus.current as Record<PropertyKey, unknown>;
      let changed = false;
      for (const [key, value] of seen.current) {
        if (!Object.is(now[key], value)) { changed = true; break; }
      }
      if (!changed) return;
      // Remember the new values even for fields the next render may not
      // read again, so they don't keep triggering redraws.
      for (const key of seen.current.keys()) seen.current.set(key, now[key]);
      redraw();
    };
    bus.listeners.add(check);
    check(); // the store may have moved on between our render and now
    return () => { bus.listeners.delete(check); };
  }, [bus]);

  const read = (key: PropertyKey): unknown => {
    const value = (bus.current as Record<PropertyKey, unknown>)[key];
    if (typeof value === 'function') {
      let w = wrappers.current.get(key);
      if (!w) {
        w = (...args: unknown[]) => ((bus.current as Record<PropertyKey, (...a: unknown[]) => unknown>)[key])(...args);
        wrappers.current.set(key, w);
      }
      return w;
    }
    if (typeof key !== 'symbol') seen.current.set(key, value);
    return value;
  };

  // A fresh stand-in each render, so `[store]` effect/memo dependencies
  // still update whenever this component redraws.
  return new Proxy({} as S, {
    get: (_t, key) => read(key),
    has: (_t, key) => key in bus.current,
    ownKeys: () => Reflect.ownKeys(bus.current),
    getOwnPropertyDescriptor: (_t, key) =>
      key in bus.current ? { configurable: true, enumerable: true, value: read(key) } : undefined,
  });
}
