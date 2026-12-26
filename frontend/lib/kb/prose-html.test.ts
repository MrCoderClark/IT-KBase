import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { proseHtml } from "./prose-html";

describe("prose html", () => {
  it("turns dashed paragraphs into one list with inline code", () => {
    assert.equal(
      proseHtml("<p>- `sysprep /generalize` fails</p><p>- The image will not boot</p>"),
      "<ul><li><code>sysprep /generalize</code> fails</li><li>The image will not boot</li></ul>",
    );
  });

  it("keeps the first number and text around a list", () => {
    assert.equal(
      proseHtml("<p>Next:<br>2. Open **Settings**<br>3. Restart</p><p>Done.</p>"),
      '<p>Next:</p><ol start="2"><li>Open <strong>Settings</strong></li><li>Restart</li></ol><p>Done.</p>',
    );
  });

  it("leaves plain and already structured HTML alone", () => {
    for (const html of ["<p>Restart the computer.</p>", "<ol><li>Type `exit`</li></ol>", "<p>A well-known port</p>"]) {
      assert.equal(proseHtml(html), html);
    }
  });

  it("does not unescape author text", () => {
    assert.equal(proseHtml("<p>- &lt;script&gt;</p>"), "<ul><li>&lt;script&gt;</li></ul>");
  });
});
