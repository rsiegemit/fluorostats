// A bright-region run's settings in Methods: each by the one name the settings form and the Record give it (r15 paper N16).

import { describe, expect, it } from "vitest";
import type { Analysis, Param } from "@/api/types";
import { CATALOG } from "@/test/catalog";
import labelled from "@/test/catalogLabels.json";
import { methodsParagraph } from "./analyses";
import { DOMAIN_SETTING_NAMES } from "./methods";
import { recordParams, settingLabel } from "./record";

const LABELLED = labelled as unknown as { id: string; title: string; params: Param[] }[];

describe("a bright-region run's settings", () => {
  it("are named in Methods as the Record names them, one name each, with the catalog and before it is read", () => {
    const params = { enrich: 1.5, n_sigma: 3, min_diameter_um: 20, background_sigma_um: 150, split_min_distance_um: 16 };
    const groups = [{ name: "A", stacks: [{ label: "a1", path: "/d/a1.tif" }] }];
    const config = { tool: "domains", resolved: { channel: 1, surface: "detect", params, groups } };
    const recorded = recordParams("domains", LABELLED);
    const names = Object.keys(params).map((k) => settingLabel(`params.${k}`, recorded).toLowerCase());
    expect(names).toEqual(Object.keys(params).map((k) => DOMAIN_SETTING_NAMES[k]!.toLowerCase()));
    const catalog = [{ ...CATALOG.find((a) => a.id === "domains")!, tested_metrics: [], params: LABELLED.find((a) => a.id === "domains")!.params }] as Analysis[];
    for (const text of [methodsParagraph(config, catalog), methodsParagraph(config)]) {
      for (const name of names) expect(text).toContain(name);
      expect(text).not.toMatch(/enrichment threshold|noise threshold|minimum region diameter|local-background scale|split distance/);
    }
  });
});
