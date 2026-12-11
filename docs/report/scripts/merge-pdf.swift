// Склеює курсову в один PDF, зберігаючи клікабельний зміст і закладки обох документів:
//   swift scripts/merge-pdf.swift build/main.pdf build/tz.pdf <вихід.pdf> <після якої сторінки main вставити ТЗ>
// Сторінки ТЗ переносяться в main.pdf як є, тому посилання всередині обох документів працюють.
// Потребує macOS (PDFKit).
import PDFKit

let args = CommandLine.arguments
guard args.count == 5, let after = Int(args[4]),
      let main = PDFDocument(url: URL(fileURLWithPath: args[1])),
      let tz = PDFDocument(url: URL(fileURLWithPath: args[2])) else {
  print("використання: merge-pdf.swift main.pdf tz.pdf out.pdf N"); exit(1)
}

let tzOutline = tz.outlineRoot
let tzPages = (0..<tz.pageCount).map { tz.page(at: $0)! }
for (i, page) in tzPages.enumerated() { main.insert(page, at: after + i) }

// Закладки ТЗ -- окремою гілкою «Технічне завдання» перед закладками записки.
let root = main.outlineRoot ?? PDFOutline()
let branch = PDFOutline()
branch.label = "Технічне завдання"
branch.destination = PDFDestination(page: tzPages[0], at: NSPoint(x: 0, y: tzPages[0].bounds(for: .mediaBox).height))
if let t = tzOutline {
  while t.numberOfChildren > 0 { let c = t.child(at: 0)!; c.removeFromParent(); branch.insertChild(c, at: branch.numberOfChildren) }
}
root.insertChild(branch, at: 0)
main.outlineRoot = root

var broken = 0
for i in 0..<main.pageCount {
  for an in main.page(at: i)!.annotations where an.type == "Link" && an.url == nil {
    if an.destination?.page == nil { broken += 1 }
  }
}
guard main.write(to: URL(fileURLWithPath: args[3])) else { print("не вдалося записати \(args[3])"); exit(1) }
print("\(args[3]): \(main.pageCount) сторінок, непрацюючих посилань: \(broken)")
