import AppKit
import SwiftUI
import WidgetKit

// A user-enabled desktop panel for local builds that the WidgetKit gallery won't list.
@MainActor
final class DesktopController: NSObject, NSApplicationDelegate {
    let model: CardModel
    let hidden: Bool
    var panel: DesktopPanel!
    var timer: Timer?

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
        timer = Timer.scheduledTimer(withTimeInterval: 30, repeats: true) { [weak self] _ in
            Task { @MainActor in self?.refresh() }
        }
        NSWorkspace.shared.notificationCenter.addObserver(self, selector: #selector(refresh),
            name: NSWorkspace.didWakeNotification, object: nil)
        // The isolated Electron test profile synthesizes to temporary files.
        if hidden { model.speak(.word) } else { model.send("ready") }
        // Lingora owns the pipe. Exit when its process exits, even after a crash.
        DispatchQueue.global().async {
            while let line = readLine() {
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
                        else { self.model.send("ready") }
                    }
                }
            }
            DispatchQueue.main.async { NSApp.terminate(nil) }
        }
    }

    @objc func refresh() {
        model.refresh(Date())
    }
}

@main
struct Desktop {
    @MainActor
    static func main() throws {
        let schedule = try Schedule.load(URL(fileURLWithPath: CommandLine.arguments[1]))
        let delegate = DesktopController(schedule: schedule, hidden: CommandLine.arguments.contains("--test"))
        let app = NSApplication.shared
        app.setActivationPolicy(.accessory)
        app.delegate = delegate
        withExtendedLifetime(delegate) { app.run() }
    }
}
