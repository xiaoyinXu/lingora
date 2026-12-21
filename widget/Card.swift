import SwiftUI
import AppKit

enum CardMode: String, CaseIterable {
    case both, word, sentence
    func label(_ chinese: Bool) -> String {
        switch self {
        case .both: chinese ? "词句合览" : "Word and sentence"
        case .word: chinese ? "只看单词" : "Word only"
        case .sentence: chinese ? "只看句子" : "Sentence only"
        }
    }
    var symbol: String {
        switch self {
        case .both: "rectangle.split.1x2"
        case .word: "book"
        case .sentence: "quote.bubble"
        }
    }
}

enum Part: String {
    case word, sentence
    func readLabel(_ chinese: Bool) -> String {
        if self == .word { return chinese ? "朗读单词" : "Read word aloud" }
        return chinese ? "朗读句子" : "Read sentence aloud"
    }
    func nextLabel(_ chinese: Bool) -> String {
        if self == .word { return chinese ? "换一个单词" : "Next word" }
        return chinese ? "换一句话" : "Next sentence"
    }
}

@MainActor
final class CardModel: ObservableObject {
    @Published private(set) var schedule: Schedule
    @Published var chinese = false
    var date: Date { schedule.date }
    @Published private(set) var mode: CardMode = .both
    @Published var bookmarkError = false
    @Published private(set) var playing: Part?
    @Published private(set) var failed = false
    private var serial = 0
    var send: (String) -> Void = { _ in }

    init(_ schedule: Schedule) {
        self.schedule = schedule
    }

    var item: Lesson { schedule.lesson() }
    var browsing: Bool { schedule.browsing == true && schedule.stale != true }
    var busy: Bool { schedule.draws?.values.contains("loading") == true }

    func saved(_ part: Part) -> Bool {
        (part == .word ? schedule.savedWord : schedule.savedSentence) == true
    }
    func bookmark(_ part: Part) {
        guard !schedule.lessons.isEmpty else { return }
        bookmarkError = false
        let text = part == .word ? item.word : item.sentence
        send((saved(part) ? "remove " : "save ") + part.rawValue + " " + text)
    }

    func select(_ mode: CardMode) {
        if mode != self.mode { stop() }
        self.mode = mode
    }

    func next(_ part: Part) {
        guard !schedule.lessons.isEmpty, schedule.stale != true,
              schedule.draws?[part.rawValue] != "loading" else { return }
        if playing == part { stop() }
        failed = false
        bookmarkError = false
        send("next " + part.rawValue)
    }

    func today() {
        guard !busy else { return }
        stop()
        send("today")
    }

    func update(_ newSchedule: Schedule) {
        let next = newSchedule.lesson()
        if (playing == .word && next.word != item.word) ||
           (playing == .sentence && next.sentence != item.sentence) { stop() }
        schedule = newSchedule
    }

    func stop() {
        failed = false
        guard playing != nil else { return }
        playing = nil
        send("stop \(serial)")
    }

    func speak(_ part: Part) {
        guard !schedule.lessons.isEmpty else { return }
        if playing == part { stop(); return }
        failed = false
        serial += 1
        playing = part
        let text = part == .word ? item.word : item.sentence
        send("speak \(serial) " + text.replacingOccurrences(of: "\n", with: " "))
    }

    func finished(_ id: Int, success: Bool) {
        guard serial == id, playing != nil else { return }
        playing = nil
        failed = !success
    }
}

struct CardView: View {
    @ObservedObject var model: CardModel
    @Environment(\.colorScheme) private var scheme
    private var chinese: Bool { model.chinese }
    private var compact: Bool { model.mode == .both }
    private var accent: Color {
        scheme == .dark ? Color.mint : Color(red: 0.07, green: 0.41, blue: 0.35)
    }

    private var header: some View {
        HStack(spacing: 6) {
            Image(systemName: "sun.horizon.fill").symbolRenderingMode(.palette)
                .foregroundStyle(accent, Color.orange)
            Text(chinese ? "语屿" : "Lingora").fontWeight(.semibold)
            Text(model.date, format: .dateTime.month(.twoDigits).day(.twoDigits))
                .monospacedDigit().opacity(0.8).padding(.leading, 3)
            Spacer()
            if model.bookmarkError {
                Text(chinese ? "收藏失败" : "Save failed").foregroundStyle(.orange)
            } else if model.failed {
                Text(chinese ? "朗读失败" : "Voice error").font(.system(size: 11)).foregroundStyle(.orange)
                    .help(chinese ? "请检查语屿设置中的系统音色。" : "Check the voice in Lingora settings.")
            } else if model.browsing && !model.busy {
                Button(action: model.today) {
                    Label(chinese ? "今天" : "Today", systemImage: "arrow.uturn.backward")
                        .font(.system(size: 11)).frame(height: 26).contentShape(Rectangle())
                }.help(chinese ? "回到今天的词句" : "Back to today’s word and sentence")
            }
            HStack(spacing: 1) {
                ForEach(CardMode.allCases, id: \.self) { mode in
                    let selected = mode == model.mode
                    Button { model.select(mode) } label: {
                        Image(systemName: mode.symbol).font(.system(size: 13, weight: .medium))
                            .frame(width: 30, height: 23)
                            .background(selected ? accent : Color.clear, in: RoundedRectangle(cornerRadius: 7))
                            .foregroundStyle(selected ? (scheme == .dark ? Color.black : .white) : accent)
                            .contentShape(Rectangle())
                    }
                    .accessibilityLabel(mode.label(chinese))
                    .accessibilityAddTraits(selected ? .isSelected : [])
                    .help(mode.label(chinese))
                }
            }.padding(2).background(accent.opacity(0.09), in: RoundedRectangle(cornerRadius: 9))
        }.font(.system(size: 12)).foregroundStyle(accent)
    }

    private func action(_ symbol: String, _ label: String, active: Bool = false,
                        perform: @escaping () -> Void) -> some View {
        Button(action: perform) {
            Image(systemName: symbol).font(.system(size: 13, weight: .medium))
                .frame(width: 28, height: 28)
                .foregroundStyle(active ? Color.white : accent)
                .background(active ? Color(red: 0.09, green: 0.47, blue: 0.4) : accent.opacity(0.08), in: Circle())
                .contentShape(Rectangle())
        }.accessibilityLabel(label).help(label)
    }

    private func controls(_ part: Part) -> some View {
        let reading = model.playing == part
        let saved = model.saved(part)
        let title = part == .word ? (chinese ? "单词" : "word") : (chinese ? "句子" : "sentence")
        let label = (saved ? (chinese ? "取消收藏" : "Unsave ") : (chinese ? "收藏" : "Save ")) + title
        let state = model.schedule.draws?[part.rawValue]
        return HStack(spacing: 4) {
            action(saved ? "bookmark.fill" : "bookmark", label, active: saved) { model.bookmark(part) }
            action(reading ? "stop.fill" : "speaker.wave.2", reading ? (chinese ? "停止朗读" : "Stop speaking") : part.readLabel(chinese),
                   active: reading) { model.speak(part) }
            if state == "loading" {
                ProgressView().controlSize(.small).frame(width: 28, height: 28)
                    .accessibilityLabel(chinese ? "生成中" : "Generating")
            } else if state == "error" {
                action("exclamationmark.arrow.circlepath", chinese ? "生成失败，点击重试" : "Generation failed. Retry") { model.next(part) }
            } else {
                action("arrow.clockwise", part.nextLabel(chinese)) { model.next(part) }
                    .disabled(model.schedule.stale == true)
            }
        }
    }

    private func word(_ item: Lesson) -> some View {
        VStack(alignment: .leading, spacing: compact ? 2 : 6) {
            HStack(alignment: .firstTextBaseline, spacing: 7) {
                Text(item.word).font(.system(size: compact ? 24 : 30, weight: .medium, design: .serif))
                    .layoutPriority(1)
                Text("/\(item.ipa)/").font(.system(size: 12)).foregroundStyle(.secondary)
            }.lineLimit(1).minimumScaleFactor(0.72)
            Text("\(item.pos)  \(item.meaning)").font(.system(size: compact ? 13 : 14))
                .lineLimit(1).minimumScaleFactor(0.8)
            if !compact {
                Text(item.example).font(.system(size: 14)).foregroundStyle(.secondary)
                    .lineLimit(3).minimumScaleFactor(0.86)
            }
        }
    }

    private func sentence(_ item: Lesson) -> some View {
        VStack(alignment: .leading, spacing: compact ? 3 : 9) {
            Text(item.sentence).font(.system(size: compact ? 16 : 21, weight: .medium, design: .serif))
                .lineLimit(compact ? 2 : 3).minimumScaleFactor(0.76)
            Text(item.translation).font(.system(size: compact ? 12 : 14)).foregroundStyle(.secondary)
                .lineLimit(compact ? 1 : 2).minimumScaleFactor(0.78)
        }
    }

    var body: some View {
        let item = model.item
        VStack(spacing: 0) {
            header
            if item.word.isEmpty {
                Text(model.schedule.failed == true
                     ? (chinese ? "生成失败，请在语屿中重试。" : "Open Lingora to retry.")
                     : (chinese ? "Codex 正在生成今日词句…" : "Codex is preparing today’s lesson…"))
                    .font(.system(size: 14)).foregroundStyle(.secondary)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                if model.mode != .sentence {
                    HStack(spacing: 6) {
                        word(item).frame(maxWidth: .infinity, alignment: .leading)
                        controls(.word)
                    }.frame(maxHeight: .infinity)
                }
                if compact { Divider() }
                if model.mode != .word {
                    HStack(spacing: 6) {
                        sentence(item).frame(maxWidth: .infinity, alignment: .leading)
                        controls(.sentence)
                    }.frame(maxHeight: .infinity)
                }
            }
        }
        .environment(\.locale, Locale(identifier: chinese ? "zh_CN" : "en_US"))
        .buttonStyle(.plain)
        .padding(.horizontal, 15).padding(.top, 10).padding(.bottom, 8)
        .frame(width: 364, height: 170).background(Sea())
        .clipShape(RoundedRectangle(cornerRadius: 22, style: .continuous))
    }
}

// A desktop panel should respond to the first click without taking focus.
final class CardHost: NSHostingView<CardView> {
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
}

final class DesktopPanel: NSPanel {
    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }
}
