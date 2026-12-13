import type { Scalar } from "@/api/types";
import { typeColumns } from "./tableModel";
import { meanDecimals } from "./TablesTab";

const columns = ["group", "lambda_mean_um", "lambda_sem_um", "normalized_mean", "normalized_sem"];
const row: Scalar[] = ["12 h", 126.04, 19.6612, 97.1, 1.234];
const cols = typeColumns({ columns, rows: [row], truncated: false });
const indexOf = new Map(columns.map((c, i) => [c, i]));
const at = (name: string) => meanDecimals(cols[indexOf.get(name)!]!, row, indexOf, 1);

// r15 timecourse R15-6: "λ, mean (µm) 126" beside "λ, SEM (µm) 19.66"
describe("a mean and its SEM read at one precision in a depth table", () => {
  it("a column with its unit after the statistic (lambda_sem_um) at its mean's decimals", () => {
    expect(at("lambda_mean_um")).toBe(0);
    expect(at("lambda_sem_um")).toBe(0);
  });
  it("as a column with no unit does", () => {
    expect(at("normalized_sem")).toBe(1);
  });
});
