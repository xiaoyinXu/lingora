import SwiftUI
import WidgetKit
import AppKit

@main
struct Preview {
    @MainActor
    static func main() throws {
        let path = CommandLine.arguments.dropFirst().first ?? "tests/fixtures/daily.json"
        var schedule = try Schedule.load(URL(fileURLWithPath: path))
        if schedule.token == nil { schedule.token = UUID() }
        let lesson = schedule.lesson()
        precondition(!schedule.lessons.isEmpty)
        precondition(lesson.word == schedule.lessons[0].word)
        precondition(lesson.sentence == schedule.lessons[0].sentence)
        print("Generated lesson snapshot: \(lesson.word) / \(lesson.sentence)")
        try FileManager.default.createDirectory(atPath: "screenshots", withIntermediateDirectories: true)
        let model = CardModel(schedule)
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
        precondition(messages.last == "next word" && model.playing == .sentence)
        var pending = schedule
        pending.draws = ["word": "loading"]
        model.update(pending)
        model.next(.word)
        precondition(messages.filter { $0 == "next word" }.count == 1)
        model.next(.sentence)
        precondition(model.playing == nil && messages.suffix(2) == ["stop 2", "next sentence"])
        var next = schedule
        if let second = CommandLine.arguments.dropFirst(2).first {
            next = try Schedule.load(URL(fileURLWithPath: second))
            precondition(next.lesson().word != lesson.word && next.lesson().sentence != lesson.sentence)
        } else if schedule.lessons.count > 1 {
            next = Schedule(day: schedule.day, lessons: [schedule.lessons[1]])
        }
        next.browsing = true
        model.update(next)
        model.bookmark(.word)
        model.bookmark(.sentence)
        precondition(messages.suffix(2) == ["save word " + model.item.word, "save sentence " + model.item.sentence])
        next.savedWord = true
        model.update(next)
        try capture("next")
        next.savedSentence = true
        model.update(next)
        try capture("saved")
        model.bookmark(.sentence)
        precondition(messages.last == "remove sentence " + model.item.sentence)
        model.select(.word)
        try capture("word")
        model.select(.sentence)
        try capture("sentence")
        model.today()
        precondition(messages.last == "today")
        model.update(schedule)
        precondition(!model.browsing && model.item.word == lesson.word && model.item.sentence == lesson.sentence)
        model.update(.waiting)
        precondition(model.item.word.isEmpty)
        print("Desktop card modes, requests, bookmarks, playback and daily reset passed")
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
        var messages: [String] = []
        model.send = { messages.append($0) }
        click(270,68)
        click(270,128)
        precondition(messages == ["save word " + model.item.word, "save sentence " + model.item.sentence])
        var saved = schedule
        saved.browsing = true
        saved.savedWord = true
        saved.savedSentence = true
        model.update(saved)
        RunLoop.main.run(until: Date(timeIntervalSinceNow: 0.1))
        click(270,68)
        click(270,128)
        precondition(messages.suffix(2) == ["remove word " + model.item.word, "remove sentence " + model.item.sentence])
        click(335,68)
        precondition(messages.last == "next word")
        click(300,68)
        precondition(model.playing == .word)
        click(300,68)
        precondition(model.playing == nil)
        click(302,128)
        precondition(model.playing == .sentence)
        click(335,128)
        precondition(messages.last == "next sentence" && model.playing == nil)
        click(303,24)
        precondition(model.mode == .word)
        click(332,24)
        precondition(model.mode == .sentence)
        click(273,24)
        precondition(model.mode == .both)
        click(234,24)
        precondition(messages.last == "today")
        print("Native button click tests passed")
    }
}
