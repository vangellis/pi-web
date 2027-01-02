import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { tsconfigPaths: true });
const { extensionDescriptionFromSource, readExtensionDescriptionFile } = await jiti.import("./extension-description.ts");

test("reads the leading line or block comment of an extension", () => {
  assert.equal(
    extensionDescriptionFromSource('import x from "y";\n\n// First line.\n// Second line.\nexport default () => {};\n'),
    "First line. Second line.",
  );
  assert.equal(
    extensionDescriptionFromSource('/**\n * A block description.\n * @param pi extension API\n */\nimport x from "y";\n'),
    "A block description.",
  );
  assert.equal(extensionDescriptionFromSource("// @ts-nocheck\nexport default () => {};\n"), undefined);
  assert.equal(extensionDescriptionFromSource("export default () => {};\n"), undefined);
});

test("caps a long extension description and reads from a file", async () => {
  const dir = await mkdtemp(join(tmpdir(), "pi-web-extension-description-"));
  try {
    const file = join(dir, "example.ts");
    await writeFile(file, `// ${"word ".repeat(150)}\nexport default () => {};\n`);
    const description = readExtensionDescriptionFile(file);
    assert.ok(description);
    assert.equal(description.length, 500);
    assert.ok(description.endsWith("…"));
    assert.equal(readExtensionDescriptionFile(join(dir, "missing.ts")), undefined);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
