import { describe, expect, it } from "vitest";
import type { ScriptAction } from "./script-file-schema.ts";
import { findUploadFileBindingProblems, listFilePathsNamedByStep } from "./upload-file-binding.ts";

function uploadOf(file: string): ScriptAction {
  return { kind: "upload", locator: { role: "button", name: "Orders file" }, file };
}

describe("upload file binding", () => {
  it("reads file paths from straight quotes, curly quotes and backticks", () => {
    expect(
      listFilePathsNamedByStep(
        'Choose "upload-files/orders.csv", then “upload-files/more.csv”, then `upload-files/returns.csv`.',
      ),
    ).toEqual(["upload-files/orders.csv", "upload-files/more.csv", "upload-files/returns.csv"]);
  });

  it("accepts an upload of a file the step names", () => {
    const step = { text: 'Choose the file "upload-files/orders.csv" to import.' };
    expect(findUploadFileBindingProblems(step, [uploadOf("upload-files/orders.csv")])).toEqual([]);
  });

  it("rejects an upload of a file the step does not name", () => {
    const step = { text: 'Choose the file "upload-files/orders.csv" to import.' };
    expect(findUploadFileBindingProblems(step, [uploadOf("upload-files/returns.csv")])).toEqual([
      expect.stringContaining("Action 1 uploads the file upload-files/returns.csv"),
    ]);
  });

  it("rejects a path that only resembles the one the step names", () => {
    const step = { text: 'Choose the file "upload-files/orders.csv" to import.' };
    for (const file of ["orders.csv", "upload-files/orders.csv.bak", "Upload-Files/orders.csv"]) {
      expect(findUploadFileBindingProblems(step, [uploadOf(file)])).toHaveLength(1);
    }
  });

  it("rejects an upload when the step names the file without quotes or backticks", () => {
    const step = { text: "Choose the file upload-files/orders.csv to import." };
    expect(findUploadFileBindingProblems(step, [uploadOf("upload-files/orders.csv")])).toHaveLength(
      1,
    );
  });

  it("has nothing to say about actions that are not uploads", () => {
    const step = { text: 'Click "Import".' };
    expect(
      findUploadFileBindingProblems(step, [
        { kind: "click", locator: { role: "button", name: "Import" } },
      ]),
    ).toEqual([]);
  });
});
