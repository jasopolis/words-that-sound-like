import "@testing-library/jest-dom";
import { render } from "@testing-library/react";
import { HeroBackground } from "../components/hero-background";

const glyphText = (sequence: Element) =>
  [...sequence.querySelectorAll(".hero-glyph")].map((glyph) =>
    glyph.getAttribute("data-glyph"),
  );

it("renders a decorative, non-interactive animated backdrop", () => {
  const { container } = render(<HeroBackground />);
  const backdrop = container.firstElementChild as HTMLElement;

  expect(backdrop).toHaveAttribute("aria-hidden", "true");
  expect(backdrop).toHaveClass("pointer-events-none", "select-none");
  expect(backdrop.querySelector("a, button, input, [tabindex]")).toBeNull();
  expect(backdrop.textContent).toBe("");
  expect(container.querySelectorAll(".hero-glyph-lane")).toHaveLength(3);
});

it("duplicates each glyph sequence so the drift loop is seamless", () => {
  const { container } = render(<HeroBackground />);
  const tracks = [...container.querySelectorAll(".hero-glyph-track")];

  expect(tracks).toHaveLength(3);
  for (const track of tracks) {
    const sequences = [...track.querySelectorAll(".hero-glyph-sequence")];
    expect(sequences).toHaveLength(2);
    expect(glyphText(sequences[0])).toEqual(glyphText(sequences[1]));
  }
});
