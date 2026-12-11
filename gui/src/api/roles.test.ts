import { CATALOG } from "@/test/catalog";
import { ROLE } from "./types";

describe("stack roles", () => {
  // catalog.json is the served catalog (tests/test_gui_server.py), whose roles are `manifest.STACK_ROLES`
  it("are the roles the manifest analyses accept, and no other", () => {
    const served = new Set(CATALOG.flatMap((a) => a.roles ?? []));
    expect([...served].sort()).toEqual(Object.values(ROLE).sort());
  });
});
