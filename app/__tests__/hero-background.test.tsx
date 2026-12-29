import "@testing-library/jest-dom";
import { render } from "@testing-library/react";
import { HeroBackground } from "../components/hero-background";

const glyphText = (grid: Element) =>
  [...grid.querySelectorAll(".hero-glyph")].map((glyph) =>
    glyph.getAttribute("data-glyph"),
  );

it("renders a decorative, non-interactive animated backdrop", () => {
  const { container } = render(<HeroBackground />);
  const backdrop = container.firstElementChild as HTMLElement;

  expect(backdrop).toHaveAttribute("aria-hidden", "true");
  expect(backdrop).toHaveClass("pointer-events-none", "select-none");
  expect(backdrop.querySelector("a, button, input, [tabindex]")).toBeNull();
  expect(backdrop.textContent).toBe("");
  expect(container.querySelectorAll(".hero-glyph-track")).toHaveLength(1);
});

it("duplicates a full grid of single IPA glyphs for a seamless drift loop", () => {
  const { container } = render(<HeroBackground />);
  const grids = [...container.querySelectorAll(".hero-glyph-grid")];

  expect(grids).toHaveLength(2);
  const glyphs = glyphText(grids[0]);
  expect(glyphs).toHaveLength(30);
  expect(glyphs.every((glyph) => glyph && [...glyph].length === 1)).toBe(true);
  expect(new Set(glyphs).size).toBe(30);
  expect(glyphText(grids[1])).toEqual(glyphs);
});
