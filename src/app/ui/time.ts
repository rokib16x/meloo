/** Timestamps arrive as Date objects from row reads and as text from reports; show both the same way. */
export const when = (v: string | Date): string => new Date(v).toISOString().slice(0, 16).replace("T", " ");
export const hhmm = (v: string | Date): string => new Date(v).toISOString().slice(11, 16);
