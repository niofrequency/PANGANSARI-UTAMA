// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { StoreBridge, useStoreBus } from '../../src/store/StoreBridge';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type S = { logs: string[]; messages: string[]; send: (m: string) => void };

describe('StoreBridge: a screen redraws only for the fields it reads', () => {
  it('chat updates redraw Chat, not the logs screen, and actions stay stable', async () => {
    const renders = { logs: 0, chat: 0 };
    const sendRefs = new Set<unknown>();
    let setStore!: (fn: (s: S) => S) => void;

    function Logs() {
      const store = useStoreBus<S>();
      renders.logs += 1;
      sendRefs.add(store.send);
      return <p>{store.logs.length}</p>;
    }
    function Chat() {
      const store = useStoreBus<S>();
      renders.chat += 1;
      return <p>{store.messages.join(',')}</p>;
    }
    const screens = <><Logs /><Chat /></>;
    function Root() {
      const [store, set] = useState<S>({ logs: [], messages: [], send: () => {} });
      setStore = set;
      return <StoreBridge store={{ ...store, send: () => {} }}>{screens}</StoreBridge>;
    }

    const el = document.createElement('div');
    const root = createRoot(el);
    await act(async () => root.render(<Root />));
    expect(renders).toEqual({ logs: 1, chat: 1 });

    await act(async () => setStore((s) => ({ ...s, messages: ['hi'] })));
    expect(renders).toEqual({ logs: 1, chat: 2 });
    expect(el.textContent).toContain('hi');

    await act(async () => setStore((s) => ({ ...s, logs: ['a'] })));
    expect(renders).toEqual({ logs: 2, chat: 2 });
    expect(el.textContent).toContain('1');

    // A new function each store render, but the screen gets one stable one.
    expect(sendRefs.size).toBe(1);
    await act(async () => root.unmount());
  });
});
