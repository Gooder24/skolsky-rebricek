import assert from "node:assert/strict";
import { test } from "node:test";
import { codesIn } from "../src/edupage-watch.ts";

test("codes come only from people's recent messages to the reader", () => {
  const now = Date.parse("2026-12-13T12:00:00Z");
  const found = codesIn([
    { id: "1", ts: now - 60_000, sender: "Dana Nová", me: false, text: "ahoj oata-7kxp" },
    { id: "2", ts: now - 60_000, sender: "Ja", me: true, text: "OATA-7KXP" },
    { id: "3", ts: now - 3 * 86_400_000, sender: "Staré", me: false, text: "OATA-ABCD" },
    { id: "4", ts: now, sender: "EduPage", me: false, text: "OATA-EFGH" },
    { id: "5", ts: now, sender: "Ivo", me: false, text: "OATA-0OI1 nie je kód, OATA-K2M9 áno" },
  ], now);
  assert.deepEqual(found, [
    { id: "1:OATA-7KXP", code: "OATA-7KXP", sender: "Dana Nová" },
    { id: "5:OATA-K2M9", code: "OATA-K2M9", sender: "Ivo" },
  ]);
});
