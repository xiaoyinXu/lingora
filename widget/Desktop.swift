import AppKit
import SwiftUI
import WidgetKit

// A user-enabled desktop panel for local builds that the WidgetKit gallery won't list.
final class DesktopPanel: NSPanel {
    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }
}

@MainActor
final class DesktopController: NSObject, NSApplicationDelegate {
    let schedule: Schedule
    let hidden: Bool
    var panel: DesktopPanel!
    var timer: Timer?
    var lastLesson: Lesson?

    init(schedule: Schedule, hidden: Bool) {
        self.schedule = schedule
        self.hidden = hidden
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
        refresh()
        if !hidden { panel.orderFrontRegardless() }
        timer = Timer.scheduledTimer(withTimeInterval: 30, repeats: true) { [weak self] _ in
            Task { @MainActor in self?.refresh() }
        }
        NSWorkspace.shared.notificationCenter.addObserver(self, selector: #selector(refresh),
            name: NSWorkspace.didWakeNotification, object: nil)
        FileHandle.standardOutput.write(Data("ready\n".utf8))
        // Lingora owns the pipe. Exit when its process exits, even after a crash.
        DispatchQueue.global().async {
            _ = FileHandle.standardInput.readDataToEndOfFile()
            DispatchQueue.main.async { NSApp.terminate(nil) }
        }
    }

    @objc func refresh() {
        let item = schedule.lesson(Date())
        if let lastLesson, lastLesson.word == item.word && lastLesson.sentence == item.sentence &&
            Calendar.current.isDate(lastLesson.date, inSameDayAs: item.date) { return }
        lastLesson = item
        let content = DailyView(item: item, family: .systemMedium)
            .padding(16).frame(width:364, height:170).background(Sea())
            .clipShape(RoundedRectangle(cornerRadius:22,style:.continuous))
            .allowsHitTesting(false)
        panel.contentView = NSHostingView(rootView:content)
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
