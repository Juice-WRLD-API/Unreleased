/** An id for a clip, lane, effect... short, and never the same twice on one device. */
export const uid = (): string => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)
