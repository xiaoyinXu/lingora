import AppKit
import SwiftUI
import WidgetKit

// A user-enabled desktop panel for local builds that the WidgetKit gallery won't list.
@MainActor
final class DesktopController: NSObject, NSApplicationDelegate {
    let model: CardModel
    let hidden: Bool
    var panel: DesktopPanel!
    private var started = false
    private var testingBookmarks = false

    init(schedule: Schedule, hidden: Bool) {
        self.model = CardModel(schedule)
        self.hidden = hidden
        self.model.chinese = CommandLine.arguments.contains("zh-CN")
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        let screen = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1024, height: 768)
        let frame = NSRect(x: screen.minX + 26, y: screen.maxY - 196, width: 364, height: 170)
        panel = DesktopPanel(contentRect: frame, styleMask: [.borderless, .nonactivatingPanel],
                             backing: .buffered, defer: false)
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hidesOnDeactivate = false
        panel.isMovableByWindowBackground = true
        panel.isReleasedWhenClosed = false
        panel.level = NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.desktopIconWindow)) + 1)
        panel.collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle]
        if !hidden { panel.setFrameAutosaveName("LingoraDailyDesktop") }
        model.send = { line in FileHandle.standardOutput.write(Data((line + "\n").utf8)) }
        panel.contentView = CardHost(rootView: CardView(model: model))
        if !hidden { panel.orderFrontRegardless() }
        // Lingora owns the pipe. Exit when its process exits, even after a crash.
        DispatchQueue.global().async {
            while let line = readLine() {
                if line.hasPrefix("daily "),
                   let schedule = try? JSONDecoder().decode(Schedule.self, from: Data(line.dropFirst(6).utf8)) {
                    DispatchQueue.main.async {
                        self.model.update(schedule)
                        if self.testingBookmarks && schedule.savedWord == true && schedule.savedSentence == true {
                            self.testingBookmarks = false
                            self.model.send("ready")
                        }
                        if !self.started {
                            if self.hidden && schedule.lessons.isEmpty { return }
                            self.started = true
                            if self.hidden { self.model.speak(.word) } else { self.model.send("ready") }
                        }
                    }
                    continue
                }
                if line == "bookmark-error" {
                    DispatchQueue.main.async { self.model.bookmarkError = true }
                    continue
                }
                let fields = line.split(separator: " ")
                if line == "language zh-CN" || line == "language en" {
                    DispatchQueue.main.async { self.model.chinese = line == "language zh-CN" }
                    continue
                }
                guard fields.count == 2, let id = Int(fields[1]) else { continue }
                let success = fields[0] == "done"
                DispatchQueue.main.async {
                    self.model.finished(id, success: success)
                    if self.hidden {
                        if !success { NSApp.terminate(nil) }
                        else if id == 1 { self.model.speak(.sentence) }
                        else {
                            self.testingBookmarks = true
                            if !self.model.saved(.word) { self.model.bookmark(.word) }
                            if !self.model.saved(.sentence) { self.model.bookmark(.sentence) }
                            if self.model.saved(.word) && self.model.saved(.sentence) {
                                self.testingBookmarks = false
                                self.model.send("ready")
                            }
                        }
                    }
                }
            }
            DispatchQueue.main.async { NSApp.terminate(nil) }
        }
    }

}

@main
struct Desktop {
    @MainActor
    static func main() throws {
        let delegate = DesktopController(schedule: .waiting, hidden: CommandLine.arguments.contains("--test"))
        let app = NSApplication.shared
        app.setActivationPolicy(.accessory)
        app.delegate = delegate
        withExtendedLifetime(delegate) { app.run() }
    }
}
