import { act, render } from "@testing-library/react";
import { useEffect } from "react";
import { MemoryRouter, Outlet, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { committedPath, useCommittedPath } from "./committedPath";

// r3 L6: Experiment's cleanup read the browser's address to tell where it was left for; the router's own route is read now
describe("the route a view is left for", () => {
  it("is the router's, read in the left view's cleanup, whatever the browser's address says", () => {
    const seen: string[] = [];
    let go: (to: string) => void = () => {};
    function Shell() {
      useCommittedPath(useLocation().pathname);
      go = useNavigate();
      return <Outlet />;
    }
    function Leaving() {
      useEffect(() => () => void seen.push(committedPath()), []);
      return null;
    }
    render(
      <MemoryRouter initialEntries={["/experiment"]}>
        <Routes>
          <Route element={<Shell />}>
            <Route path="experiment" element={<Leaving />} />
            <Route path="results" element={null} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    expect(committedPath()).toBe("/experiment");
    act(() => go("/results"));
    // the address bar never moved (a memory router): "/" there
    expect([window.location.pathname, ...seen]).toEqual(["/", "/results"]);
  });
});
