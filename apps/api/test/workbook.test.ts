import { mkdtemp, rm, rmdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { workbookHeaders, workbookTabs } from "@guide/shared/workbook";
import { expect, it } from "vitest";
import { readTab, validateWorkbook } from "../src/workbook/read";

const feeRow = {
  id: "test-fee",
  place_id: "test-place",
  fact_key: "fee",
  scope: "adult",
  value: '{"amount_paise":0,"visitor_class":"adult","per":"person"}',
  source_label: "Field note test-01, ticket counter",
  source_url: "",
  verified_at: "2026-01-02",
  verified_by: "Test reviewer",
  observed_on: "2026-01",
  action: "",
};

it("accepts a dated oral report and distinguishes a verified zero from a blank", () => {
  const free = workbookTabs.place_facts.parse(feeRow);
  const unknown = workbookTabs.place_facts.parse({
    ...feeRow, value: "", source_label: "", verified_at: "", verified_by: "",
  });
  expect(free.source_url).toBeNull();
  expect(free.observed_on).toBe("2026-01");
  expect(free.value).toEqual({ amount_paise: 0, visitor_class: "adult", per: "person" });
  expect(unknown.value).toBeNull();
});

it("reports CSV validation issues by tab, row and field", async () => {
  const directory = await mkdtemp(join(tmpdir(), "guide-workbook-"));
  try {
    const headers = workbookHeaders.place_facts;
    const values = { ...feeRow, verified_at: "", source_label: "" };
    const csv = headers.map((header) => '"' + values[header].replaceAll('"', '""') + '"').join(",");
    await writeFile(join(directory, "place_facts.csv"), `\uFEFF${headers.join(",")}\r\n${csv}\r\n`);
    const { issues, rows } = await readTab(directory, "place_facts");
    expect(rows).toEqual([]);
    expect(issues).toMatchObject([
      { tab: "place_facts", row: 2, field: "source_label" },
      { tab: "place_facts", row: 2, field: "verified_at" },
    ]);
  } finally {
    await rm(join(directory, "place_facts.csv"), { force: true });
    await rmdir(directory);
  }
});

it("accepts the blank templates as a workbook with no facts", async () => {
  const directory = fileURLToPath(new URL("../../../data/templates", import.meta.url));
  expect(await validateWorkbook(directory)).toEqual([]);
  expect((await readTab(directory, "place_facts")).rows).toEqual([]);
});
