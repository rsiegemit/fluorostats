// The catalog as the server serves it, for unit tests that build requests or read output files from it.
// catalog.json is pinned against `GET /api/analyses` by tests/test_gui_server.py.

import type { Analysis, AnalysisId } from "@/api/types";
import served from "./catalog.json";

export const CATALOG = served as unknown as Analysis[];

export const catalogEntry = (id: AnalysisId): Analysis => CATALOG.find((a) => a.id === id)!;

/** The catalog with its output files as the server serves them, for the functions that read those. */
export const TEST_CATALOG = CATALOG;
