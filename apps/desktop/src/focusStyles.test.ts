// @vitest-environment jsdom
import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

it("keeps controls keyboard-focusable without drawing an outline", () => {
  const style = document.createElement("style");
  const styles = readFileSync(resolve("src/styles.css"), "utf8");
  const rule = styles.match(/:focus,\s*:focus-visible,\s*\.avatar-choice-option:has\(input:focus-visible\)\s*\{[^}]+\}/);
  expect(rule).not.toBeNull();
  style.textContent = rule![0];
  document.head.append(style);
  const button = document.createElement("button");
  button.className = "desktop-setup-link";
  document.body.append(button);
  button.focus();
  expect(document.activeElement).toBe(button);
  expect(getComputedStyle(button).outline).toBe("none");
  button.remove();
  style.remove();
});
