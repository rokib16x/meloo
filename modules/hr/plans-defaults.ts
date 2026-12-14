/** Plan shapes and the plans a new company starts with. No imports, so the manifest can use it. */
export type PlanKind = "onboarding" | "offboarding" | "other";
export type Responsible = "employee" | "manager" | "launcher" | "user";

/** The plans a new company starts with. */
export const DEFAULT_PLANS: { name: string; kind: PlanKind; steps: { summary: string; kind: string; responsible: Responsible; due_days: number }[] }[] = [
  { name: "Onboarding", kind: "onboarding", steps: [
    { summary: "Set up the workstation, accounts and email", kind: "todo", responsible: "launcher", due_days: -3 },
    { summary: "Plan the first day and introductions", kind: "meeting", responsible: "manager", due_days: 0 },
    { summary: "Send ID, bank details and signed contract", kind: "upload", responsible: "employee", due_days: 3 },
    { summary: "Check in after the first two weeks", kind: "meeting", responsible: "manager", due_days: 14 },
  ] },
  { name: "Offboarding", kind: "offboarding", steps: [
    { summary: "Hand over work and documents", kind: "todo", responsible: "employee", due_days: 0 },
    { summary: "Return equipment, keys and badge", kind: "todo", responsible: "employee", due_days: 0 },
    { summary: "Close accounts and access", kind: "todo", responsible: "launcher", due_days: 1 },
    { summary: "Exit conversation", kind: "meeting", responsible: "manager", due_days: 0 },
  ] },
];
