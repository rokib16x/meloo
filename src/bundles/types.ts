import type { Ctx } from "@/platform/security/authorize";

/** A business type: which apps to switch on, which roles the person setting up needs, and optional sample data. */
export interface Bundle {
  id: string;
  label: string;
  tagline: string;
  description: string;
  /** App icon key (see brand/build-app-icons.py). */
  icon: string;
  /** Apps to install. Their dependencies and glue modules come along by themselves. */
  modules: string[];
  /** Roles given to the person who sets it up, on top of Owner: enough to use everything the bundle installs. */
  roles: string[];
  /** What a new company usually does first, shown after setup. */
  nextSteps: string[];
  /** Sample data so the screens are not empty. Runs as the person setting up, so it passes the same permission checks as anyone. */
  demo?: (ctx: Ctx) => Promise<void>;
}
