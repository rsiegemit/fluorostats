import { chartFileName, composeSvg, svgMarkup } from "./chartExport";

describe("saving a chart", () => {
  it("names the file after the chart, as its title reads", () => {
    expect(chartFileName("Object diameter (µm)")).toBe("Object diameter (µm)");
    expect(chartFileName("Structures per mm³")).toBe("Structures per mm³");
    expect(chartFileName("How far apart the conditions are (Cliff's δ)")).toBe("How far apart the conditions are (Cliff's δ)");
    // only what no system allows in a name goes
    expect(chartFileName("Live / dead: ratio?")).toBe("Live dead ratio");
    expect(chartFileName("..hidden.")).toBe("hidden");
    expect(chartFileName("")).toBe("Chart");
    expect(chartFileName("x".repeat(200))).toHaveLength(120);
  });

  it("writes the page's styles into the SVG, drops hover targets and adds a background", () => {
    document.body.innerHTML = `<div style="background-color: rgb(28, 31, 35)"><svg width="120" height="80" role="img"><circle class="dot" cx="5" cy="5" r="3" style="fill: rgb(230, 159, 0)"></circle><circle data-export="skip" r="9"></circle><text style="font-size: 11px">A</text></svg></div>`;
    const markup = svgMarkup(document.querySelector("svg")!);
    expect(markup.startsWith('<?xml version="1.0"')).toBe(true);
    expect(markup).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(markup).toContain('<rect width="120" height="80" fill="rgb(28, 31, 35)"');
    expect(markup).toMatch(/<circle[^>]*style="[^"]*fill:\s*rgb\(230, 159, 0\)/);
    expect(markup).not.toContain('class="dot"');
    expect(markup).not.toContain('r="9"');
    expect(markup).toMatch(/font-size:\s*11px/);
  });

  it("composes small multiples into one drawing, laid out as on screen, each named above its panel", () => {
    document.body.innerHTML = `<div style="background-color: rgb(28, 31, 35)"><svg id="a" width="300" height="200" role="img"></svg><svg id="b" width="300" height="200" role="img"></svg><svg id="c" width="300" height="200" role="img"></svg></div>`;
    const at = (id: string, left: number, top: number) => {
      const svg = document.getElementById(id) as unknown as SVGSVGElement;
      svg.getBoundingClientRect = () => ({ left, top, width: 300, height: 200 }) as DOMRect;
      return svg;
    };
    const set = composeSvg([
      { svg: at("a", 100, 50), label: "Control, n = 3" },
      { svg: at("b", 420, 50), label: "A & B" },
      { svg: at("c", 100, 300), label: "C" },
    ]);
    expect(set).toMatchObject({ width: 620, height: 474 });
    expect(set.markup).toContain('<rect width="620" height="474" fill="rgb(28, 31, 35)"/>');
    expect(set.markup).toContain('<text x="8" y="16"');
    expect(set.markup).toContain(">Control, n = 3</text><svg x=\"0\" y=\"24\"");
    expect(set.markup).toContain(">A &amp; B</text><svg x=\"320\" y=\"24\"");
    expect(set.markup).toContain(">C</text><svg x=\"0\" y=\"274\"");
    expect(set.markup.match(/<\?xml/g)).toHaveLength(1);
  });
});
