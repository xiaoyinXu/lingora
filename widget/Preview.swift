import SwiftUI
import WidgetKit
import AppKit

@main
struct Preview {
    @MainActor
    static func main() throws {
        let schedule = try Schedule.load(URL(fileURLWithPath: "src/daily.json"))
        let date = Date()
        let lesson = schedule.lesson(date)
        for zone in ["Asia/Shanghai", "America/New_York", "Pacific/Auckland"] {
            let tz = TimeZone(identifier: zone)!
            var calendar = Calendar(identifier: .gregorian)
            calendar.timeZone = tz
            let base = calendar.date(from: DateComponents(year: 2026, month: 12, day: 20, hour: 12))!
            precondition(schedule.lesson(base, timeZone: tz).word == "serendipity")
            for i in -360...365 {
                let now = calendar.date(byAdding: .day, value: i, to: base)!
                let entries = schedule.entries(from: now, timeZone: tz)
                precondition(entries.count == 8 && entries[0].date == now)
                for (first, second) in zip(entries, entries.dropFirst()) {
                    precondition(first.word != second.word && first.sentence != second.sentence)
                    precondition(calendar.component(.hour, from: second.date) == 0)
                    precondition(calendar.dateComponents([.day], from: calendar.startOfDay(for: first.date), to: second.date).day == 1)
                }
            }
        }
        print("Timeline tests passed; today: \(lesson.word) / \(lesson.sentence)")
        try FileManager.default.createDirectory(atPath: "screenshots", withIntermediateDirectories: true)
        for family in [WidgetFamily.systemSmall, .systemMedium, .systemLarge] {
            let w: CGFloat = family == .systemSmall ? 170 : 364
            let h: CGFloat = family == .systemLarge ? 382 : 170
            let name = family == .systemSmall ? "small" : (family == .systemMedium ? "medium" : "large")
            for dark in [false,true] {
                let content = DailyView(item: lesson, family: family)
                    .padding(16).frame(width: w,height: h).background(Sea())
                    .clipShape(RoundedRectangle(cornerRadius:22,style:.continuous))
                    .environment(\.colorScheme,dark ? .dark : .light)
                let renderer = ImageRenderer(content: content)
                renderer.scale = 2
                guard let cg = renderer.cgImage,
                      let data = NSBitmapImageRep(cgImage: cg).representation(using: .png, properties: [:])
                else { fatalError("Missing image") }
                let path = "screenshots/widget-\(name)\(dark ? "-dark" : "").png"
                try data.write(to: URL(fileURLWithPath:path))
            }
        }
    }
}
