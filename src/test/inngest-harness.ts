/**
 * Test helpers for Inngest function handlers (test files only). The handler
 * is called directly with a fake `step` that runs each step once, in order,
 * and records its id, so a test sees which steps ran and in what order.
 */

type Handler = (context: {
  event: { data: unknown };
  step: FakeStep;
}) => Promise<unknown>;

export type FakeStep = {
  ids: string[];
  run: (id: string, fn: () => unknown) => Promise<unknown>;
};

export function fakeStep(
  failing: Record<string, Error> = {},
): FakeStep {
  const ids: string[] = [];
  return {
    ids,
    run: async (id, fn) => {
      ids.push(id);
      if (failing[id]) throw failing[id];
      return fn();
    },
  };
}

/** The handler an Inngest function was created with. */
export function handlerOf(fn: unknown): Handler {
  return (fn as { fn: Handler }).fn;
}

/** A query chain that resolves to the next queued result, whatever is chained on it. */
export function queuedChain(results: unknown[][]): () => unknown {
  return () => {
    const proxy: unknown = new Proxy(() => {}, {
      get: (_target, prop) =>
        prop === "then"
          ? (resolve: (value: unknown) => void) => resolve(results.shift() ?? [])
          : () => proxy,
      apply: () => proxy,
    });
    return proxy;
  };
}
