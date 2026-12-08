import Foundation
import PDFKit

guard CommandLine.arguments.count > 1 else {
  fputs("usage: swift scripts/check-solutions-pdf.swift <pdf>\n", stderr)
  exit(2)
}

let url = URL(fileURLWithPath: CommandLine.arguments[1])
guard let document = PDFDocument(url: url), let raw = document.string else {
  fputs("cannot read PDF text\n", stderr)
  exit(2)
}

let text = raw
  .replacingOccurrences(of: "\n", with: " ")
  .replacingOccurrences(of: "  +", with: " ", options: .regularExpression)
  .lowercased()

let expected = [
  "ai solutions & platform engineer",
  "summary",
  "core skills",
  "experience",
  "selected projects",
  "education",
  "python",
  "llmops",
  "milvus",
  "human-in-the-loop",
  "non-technical",
  "rapidly prototyped",
  "rollback",
  "runbooks",
  "sensitive commercial data",
  "30+ services",
  "agent control tower",
  "aria-conductor",
  "htmlcraft",
  "with distinction (wam 75.67/100) — university of wollongong 2019",
  "laing17573@gmail.com",
  "+852 98520621",
  "happyliang12.github.io/cv/ai-solutions-platform"
]

let forbidden = [
  "clcm",
  "eqm",
  "ooap",
  "adk",
  "agent development kit",
  "hitl",
  "memphis",
  "associate degree",
  "city university",
  "retiring",
  "fastapi patterns",
  "p50",
  "p95",
  "bm25",
  "recall@5",
  "12,912",
  "25,041",
  "32 checkpoints",
  "3 release gates",
  "filebeat",
  "azure monitor",
  "409",
  "8-package",
  "wollongong 2018"
]

var failures: [String] = []
if document.pageCount != 2 {
  failures.append("expected 2 pages, got \(document.pageCount)")
}
for phrase in expected where !text.contains(phrase) {
  failures.append("missing text: \(phrase)")
}
for phrase in forbidden where text.contains(phrase) {
  failures.append("forbidden text: \(phrase)")
}

print("pages=\(document.pageCount)")
if failures.isEmpty {
  print("solutions pdf check: PASS")
} else {
  for failure in failures {
    fputs("FAIL: \(failure)\n", stderr)
  }
  exit(1)
}
