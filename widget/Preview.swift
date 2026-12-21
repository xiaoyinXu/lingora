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
        let model = CardModel(schedule, date: date)
        var messages: [String] = []
        model.send = { messages.append($0) }
        func capture(_ name: String, dark: Bool = false) throws {
            let view = CardView(model: model).environment(\.colorScheme, dark ? .dark : .light)
            let renderer = ImageRenderer(content: view)
            renderer.scale = 2
            guard let cg = renderer.cgImage, cg.width == 728, cg.height == 340,
                  let data = NSBitmapImageRep(cgImage: cg).representation(using: .png, properties: [:])
            else { fatalError("Missing card image") }
            try data.write(to: URL(fileURLWithPath:"screenshots/card-" + name + ".png"))
        }
        try capture("both")
        model.chinese = true
        try capture("zh")
        precondition(model.item.word == lesson.word && model.item.sentence == lesson.sentence)
        model.chinese = false
        try capture("dark", dark:true)
        model.speak(.word)
        precondition(messages.last == "speak 1 " + lesson.word)
        model.speak(.word)
        precondition(messages.last == "stop 1" && model.playing == nil)
        model.speak(.sentence)
        precondition(messages.last == "speak 2 " + lesson.sentence)
        model.finished(1, success: true)
        precondition(model.playing == .sentence)
        try capture("reading")
        model.next(.word)
        precondition(model.item.word != lesson.word && model.item.sentence == lesson.sentence && model.playing == .sentence)
        model.next(.sentence)
        precondition(model.item.sentence != lesson.sentence && model.playing == nil && messages.last == "stop 2")
        try capture("next")
        model.select(.word)
        try capture("word")
        model.select(.sentence)
        try capture("sentence")
        model.today()
        precondition(!model.browsing && model.item.word == lesson.word && model.item.sentence == lesson.sentence)
        for _ in schedule.words { model.next(.word) }
        for _ in schedule.phrases { model.next(.sentence) }
        precondition(!model.browsing)
        model.next(.word)
        model.refresh(Calendar.current.date(byAdding:.day,value:1,to:date)!)
        precondition(!model.browsing && model.item.sentence != lesson.sentence)
        print("Desktop card modes, independent rotation, playback, stop and daily reset passed")
        try testClicks(schedule)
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

    // Route mouse events only to our own transparent test panel.
    @MainActor
    static func testClicks(_ schedule: Schedule) throws {
        let app = NSApplication.shared
        app.setActivationPolicy(.accessory)
        app.finishLaunching()
        let model = CardModel(schedule)
        let host = CardHost(rootView: CardView(model: model))
        let panel = DesktopPanel(contentRect: NSRect(x: 0, y: 0, width: 364, height: 170),
                                 styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        panel.isMovableByWindowBackground = true
        panel.contentView = host
        panel.alphaValue = 0
        panel.orderFrontRegardless()
        defer { panel.orderOut(nil) }
        RunLoop.main.run(until: Date(timeIntervalSinceNow: 0.15))
        func click(_ x: CGFloat, _ y: CGFloat) {
            for type in [NSEvent.EventType.leftMouseDown, .leftMouseUp] {
                let event = NSEvent.mouseEvent(with: type, location: NSPoint(x: x, y: 170-y), modifierFlags: [],
                    timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: panel.windowNumber,
                    context: nil, eventNumber: 1, clickCount: 1, pressure: 1)!
                app.sendEvent(event)
            }
            RunLoop.main.run(until: Date(timeIntervalSinceNow: 0.08))
        }
        click(335,68)
        precondition(model.wordOffset == 1 && model.sentenceOffset == 0)
        click(300,68)
        precondition(model.playing == .word)
        click(300,68)
        precondition(model.playing == nil)
        click(302,128)
        precondition(model.playing == .sentence)
        click(335,128)
        precondition(model.sentenceOffset == 1 && model.playing == nil)
        click(303,24)
        precondition(model.mode == .word)
        click(332,24)
        precondition(model.mode == .sentence)
        click(273,24)
        precondition(model.mode == .both)
        click(234,24)
        precondition(!model.browsing)
        print("Native button click tests passed")
    }
}
