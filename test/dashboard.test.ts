import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { dashboard } from "../src/dashboard.js";

test("dashboard assets include the existing control plane workflow",()=>{
 const {html,css,js}=dashboard();
 for(const id of ["login","token","connect","disconnect","queue","policy","audit","search","filter"]) assert.ok(html.includes('id="'+id+'"'));
 assert.ok(css.includes("@media(max-width:720px)"));
 assert.ok(js.includes("/admin/state"));
 assert.ok(js.includes("/admin/decision"));
 assert.doesNotThrow(()=>new Function(js));
 assert.ok(!js.includes("innerHTML"));
 assert.ok(!js.includes("localStorage"));
});


test("dashboard reports the installed package version", () => {
  const { version } = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
  assert.ok(dashboard().html.includes("v" + version + " · Development preview"));
});

test("disconnect clears both decision history filters", () => {
  class Element {
    value = "";
    textContent = "";
    hidden = false;
    disabled = false;
    onclick?: () => void;
    classList = { toggle() {} };
    addEventListener() {}
    append() {}
    replaceChildren() {}
    querySelector() { return new Element(); }
  }
  const elements = new Map<string, Element>();
  const getElementById = (id: string) => {
    let element = elements.get(id);
    if (!element) {
      element = new Element();
      elements.set(id, element);
    }
    return element;
  };
  runInNewContext(dashboard().js, {
    document: { getElementById, createElement: () => new Element() },
    clearInterval,
  });

  getElementById("search").value = "write_note";
  getElementById("filter").value = "deny";
  const disconnect = getElementById("disconnect").onclick;
  assert.ok(disconnect);
  disconnect();

  assert.equal(getElementById("search").value, "");
  assert.equal(getElementById("filter").value, "");
  assert.equal(getElementById("shown").textContent, "0 of 0 events shown");
});
