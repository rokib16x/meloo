import { defineModule } from "@/platform/modules/define";

/** Glue module: switches itself on when both Notes and Note Tags are installed. */
export default defineModule({
  name: "notes_digest",
  version: "0.1.0",
  label: "Notes Digest",
  category: "Productivity",
  depends: ["notes", "notes_tags"],
  autoInstallWith: ["notes", "notes_tags"],
  menus: [{ key: "notes_digest.root", label: "Digest", route: "/notes/digest", groups: ["notes.user"], sequence: 21 }],
});
