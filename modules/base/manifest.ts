import { defineModule } from "@/platform/modules/define";

export default defineModule({
  name: "base",
  version: "0.2.0",
  label: "Base",
  category: "Platform",
  protected: true,
  groups: [
    { key: "base.user", label: "Base: User" },
    { key: "base.apps_admin", label: "Base: Manage apps", implies: ["base.user"] },
    { key: "base.security_admin", label: "Base: Manage roles and access", implies: ["base.user"] },
    { key: "base.org_admin", label: "Base: Manage outlets and regions", implies: ["base.user"] },
  ],
  menus: [
    { key: "base.apps", label: "Apps", route: "/apps", groups: ["base.apps_admin"], sequence: 900 },
    { key: "base.settings", label: "Settings", route: "/settings", groups: ["base.security_admin"], sequence: 910 },
  ],
  roles: [{ name: "Owner", groups: ["base.apps_admin", "base.security_admin", "base.org_admin"] }],
});
