import { resolve } from "node:path";
import { validateWorkbook } from "./read";

const [directory, ...extra] = process.argv.slice(2);
if (!directory || extra.length) {
  console.error("Usage: pnpm workbook:validate <directory>");
  process.exitCode = 1;
} else {
  const issues = await validateWorkbook(resolve(process.env.INIT_CWD ?? process.cwd(), directory));
  if (issues.length) {
    for (const issue of issues) {
      console.error(`${issue.tab}.csv:${issue.row}:${issue.field} — ${issue.message}`);
    }
    process.exitCode = 1;
  } else {
    console.log("Workbook CSV validation passed.");
  }
}
