import { describe, expect, it } from "vitest";
import { STATIC_WEB_STARTER_FILES } from "./static-web-starter";

describe("static web starter", () => {
  it("contains the referenced HTML, CSS and JavaScript files", () => {
    const files = new Map(STATIC_WEB_STARTER_FILES.map((file) => [file.path, file.content]));
    const html = files.get("index.html");
    const css = files.get("styles.css");
    const script = files.get("app.js");

    expect([...files.keys()]).toEqual(["index.html", "styles.css", "app.js"]);
    expect(html).toContain('href="styles.css"');
    expect(html).toContain('src="app.js" defer');
    expect(html).toContain("data-count-button");
    expect(html).toContain("data-count-output");
    expect(css).toContain(".counter:focus-visible");
    expect(script).toContain('querySelector("[data-count-button]")');
    expect(script).toContain('querySelector("[data-count-output]")');
    expect(script).toContain('output.value = String(count)');
  });

  it("keeps each file within the project file limit", () => {
    for (const file of STATIC_WEB_STARTER_FILES) {
      expect(new TextEncoder().encode(file.content).byteLength).toBeLessThanOrEqual(512 * 1024);
    }
  });
});
