import test from "node:test";
import assert from "node:assert/strict";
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
