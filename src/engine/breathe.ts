type WithScheduler = typeof globalThis & { scheduler?: { yield?: () => Promise<void> } }

/** Between two pieces of heavy work: lets the browser draw, and answer the visitor. */
export const breathe = () => (globalThis as WithScheduler).scheduler?.yield?.() ?? new Promise<void>((done) => setTimeout(done))
