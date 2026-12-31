import "@testing-library/jest-dom";
import { fireEvent, render } from "@testing-library/react";
import {
  getGridDimensions,
  HeroBackground,
} from "../components/hero-background";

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

it("duplicates the current grid for a seamless drift loop", () => {
  const { container } = render(<HeroBackground />);
  const grids = [...container.querySelectorAll(".hero-glyph-grid")];
  const expected = getGridDimensions(window.innerWidth / window.innerHeight);

  expect(grids).toHaveLength(2);
  const glyphs = glyphText(grids[0]);
  expect(glyphs).toHaveLength(expected.cols * expected.rows);
  expect(glyphs.every((glyph) => glyph && [...glyph].length === 1)).toBe(true);
  expect(new Set(glyphs).size).toBe(glyphs.length);
  expect(glyphText(grids[1])).toEqual(glyphs);
});

it("picks grid dimensions from the viewport aspect ratio near 16 glyphs", () => {
  expect(getGridDimensions(390 / 844)).toEqual({ cols: 3, rows: 5 });
  expect(getGridDimensions(571 / 815)).toEqual({ cols: 4, rows: 4 });
  expect(getGridDimensions(1280 / 800)).toEqual({ cols: 6, rows: 3 });
  expect(getGridDimensions(1920 / 1080)).toEqual({ cols: 7, rows: 2 });
  expect(getGridDimensions(844 / 390)).toEqual({ cols: 7, rows: 2 });

  for (const aspect of [0.2, 0.4, 0.6, 0.8, 1, 1.2, 1.5, 2, 3, 4, 6]) {
    const { cols, rows } = getGridDimensions(aspect);
    const cells = cols * rows;
    expect(cells).toBeGreaterThanOrEqual(14);
    expect(cells).toBeLessThanOrEqual(18);
  }
});

it("updates the grid dimensions when the window is resized", () => {
  const originalWidth = window.innerWidth;
  const originalHeight = window.innerHeight;
  const setViewport = (width: number, height: number) => {
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      value: width,
    });
    Object.defineProperty(window, "innerHeight", {
      configurable: true,
      value: height,
    });
  };

  try {
    setViewport(1280, 800);
    const { container } = render(<HeroBackground />);
    const firstGrid = () => container.querySelector(".hero-glyph-grid");

    expect(firstGrid()?.children).toHaveLength(18);

    setViewport(390, 844);
    fireEvent(window, new Event("resize"));
    expect(firstGrid()?.children).toHaveLength(15);
  } finally {
    setViewport(originalWidth, originalHeight);
  }
});
