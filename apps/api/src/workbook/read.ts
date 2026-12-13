import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { CsvError, parse } from "csv-parse/sync";
import { workbookHeaders, workbookTabs, type WorkbookTab } from "@guide/shared/workbook";

export type WorkbookIssue = { tab: WorkbookTab; row: number; field: string; message: string };
export type WorkbookRow<K extends WorkbookTab = WorkbookTab> = { row: number; data: ReturnType<(typeof workbookTabs)[K]["parse"]> };
type CsvRecord = { record: string[]; info: { lines: number } };

export async function readTab<K extends WorkbookTab>(directory: string, tab: K) {
  const issues: WorkbookIssue[] = [];
  const rows: WorkbookRow<K>[] = [];
  const expected: readonly string[] = workbookHeaders[tab];
  const schema = workbookTabs[tab];
  const filename = join(directory, `${tab}.csv`);

  let content: string;
  try {
    content = await readFile(filename, "utf8");
  } catch (error) {
    return { rows, issues: [{ tab, row: 1, field: "file", message: (error as Error).message }] };
  }

  let records: CsvRecord[];
  try {
    // The array overload omits the wrapper returned by csv-parse when info is enabled.
    records = parse(content, { bom: true, info: true, skip_empty_lines: true }) as unknown as CsvRecord[];
  } catch (error) {
    if (!(error instanceof CsvError)) throw error;
    const row = typeof error.lines === "number" ? error.lines : 1;
    return { rows, issues: [{ tab, row, field: "csv", message: error.message }] };
  }

  const header = records[0]?.record.map((cell) => cell.trim()) ?? [];
  if (header.length !== expected.length || !expected.every((field) => header.includes(field))) {
    return { rows, issues: [{ tab, row: 1, field: "header", message: `Expected these columns: ${expected.join(", ")}.` }] };
  }

  const byId = new Map<string, number>();
  for (const { record, info } of records.slice(1)) {
    if (record.every((value) => value.trim() === "")) continue;
    const input = Object.fromEntries(header.map((field, index) => [field, record[index].trim()]));
    const result = schema.safeParse(input);
    if (!result.success) {
      for (const issue of result.error.issues) {
        issues.push({ tab, row: info.lines, field: issue.path.join(".") || "row", message: issue.message });
      }
      continue;
    }
    const previous = byId.get(result.data.id);
    if (previous !== undefined) {
      issues.push({ tab, row: info.lines, field: "id", message: `Duplicate ID from row ${previous}.` });
      continue;
    }
    byId.set(result.data.id, info.lines);
    rows.push({ row: info.lines, data: result.data as WorkbookRow<K>["data"] });
  }
  return { rows, issues };
}

export async function validateWorkbook(directory: string): Promise<WorkbookIssue[]> {
  return (await readWorkbook(directory)).flatMap(({ issues }) => issues);
}

export async function readWorkbook(directory: string) {
  return Promise.all((Object.keys(workbookTabs) as WorkbookTab[]).map(async (tab) => ({
    tab, ...await readTab(directory, tab),
  })));
}
