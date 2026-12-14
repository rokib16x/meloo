/** The colours a kind of leave can have on calendars. Tokens, so they follow the theme; a higher number wraps round. */
export const LEAVE_COLORS = ["var(--primary)", "var(--ok)", "var(--info)", "var(--warn)", "var(--bad)", "var(--accent)", "var(--primary-solid)", "var(--n-400)"];
/** No colour means the reader may not see the kind: a neutral grey. */
export const leaveColor = (n: number | null | undefined) => (n == null ? "var(--n-400)" : LEAVE_COLORS[n % LEAVE_COLORS.length]!);
