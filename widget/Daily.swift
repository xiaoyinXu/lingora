import Foundation
import SwiftUI
import WidgetKit

struct Lesson: TimelineEntry {
    let date: Date
    var editionDate: Date? = nil
    var token: UUID?
    let word, ipa, pos, meaning, example, sentence, translation: String
}

struct Material: Decodable {
    let word, ipa, pos, meaning, example, sentence, translation: String
}

struct Schedule: Decodable {
    let day: String
    let lessons: [Material]
    var token: UUID?
    var failed: Bool? = nil
    var browsing, stale, savedWord, savedSentence: Bool?
    var draws: [String: String]?

    static let waiting = Schedule(day: "", lessons: [])

    static func load(_ url: URL) throws -> Schedule {
        try JSONDecoder().decode(Schedule.self, from: Data(contentsOf: url))
    }

    var date: Date {
        let parts = day.split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3 else { return Date() }
        return Calendar(identifier: .gregorian).date(from: DateComponents(
            year: parts[0], month: parts[1], day: parts[2], hour: 12)) ?? Date()
    }

    func lesson() -> Lesson {
        guard let w = lessons.first else {
            return Lesson(date: date, word: "", ipa: "", pos: "", meaning: "", example: "", sentence: "", translation: "")
        }
        return Lesson(date: date, token: token, word: w.word, ipa: w.ipa, pos: w.pos, meaning: w.meaning, example: w.example,
                      sentence: w.sentence, translation: w.translation)
    }
}

#if !DESKTOP
import Darwin

struct Provider: TimelineProvider {
    static func current() -> Lesson {
        // The sandbox's home is the extension container. Only the generated
        // snapshot in the user's home has a read-only file entitlement.
        guard let home = getpwuid(getuid())?.pointee.pw_dir else { return Schedule.waiting.lesson() }
        let url = URL(fileURLWithPath: String(cString: home)).appendingPathComponent(".lingora/daily.json")
        return ((try? Schedule.load(url)) ?? .waiting).lesson()
    }
    func placeholder(in context: Context) -> Lesson { Schedule.waiting.lesson() }
    func getSnapshot(in context: Context, completion: @escaping (Lesson) -> Void) {
        completion(Self.current())
    }
    func getTimeline(in context: Context, completion: @escaping (Timeline<Lesson>) -> Void) {
        let now = Date()
        let item = Self.current()
        let fresh = !item.word.isEmpty && Calendar.current.isDateInToday(item.date)
        let next = Calendar.current.startOfDay(for: now)
        let tomorrow = Calendar.current.date(byAdding: .day, value: 1, to: next)!
        let refresh = fresh ? tomorrow.addingTimeInterval(60) : now.addingTimeInterval(900)
        let entry = Lesson(date: now, editionDate: item.date, token: item.token, word: item.word, ipa: item.ipa, pos: item.pos, meaning: item.meaning,
                           example: item.example, sentence: item.sentence, translation: item.translation)
        completion(Timeline(entries: [entry], policy: .after(refresh)))
    }
}
#endif

struct Sea: View {
    @Environment(\.colorScheme) var scheme
    var body: some View {
        LinearGradient(colors: scheme == .dark
                       ? [Color(red: 0.08, green: 0.17, blue: 0.18), Color(red: 0.09, green: 0.28, blue: 0.26)]
                       : [Color(red: 0.97, green: 0.99, blue: 0.96), Color(red: 0.82, green: 0.94, blue: 0.90)],
                       startPoint: .topLeading, endPoint: .bottomTrailing)
    }
}

struct DailyView: View {
    let item: Lesson
    let family: WidgetFamily
    @Environment(\.colorScheme) private var scheme
    private var small: Bool { family == .systemSmall }
    private var large: Bool { family == .systemLarge }
    private var accent: Color {
        scheme == .dark ? Color.mint : Color(red: 0.08, green: 0.43, blue: 0.36)
    }

    @ViewBuilder
    private func bookmark(_ part: String) -> some View {
        if let token = item.token?.uuidString.lowercased(),
           let link = URL(string: "lingora://bookmark/\(token)/\(part)") {
            Link(destination: link) {
                Image(systemName: "bookmark").font(.system(size: small ? 12 : 14))
                    .foregroundStyle(accent).frame(width: small ? 17 : 24, height: small ? 17 : 24)
            }.buttonStyle(.plain).accessibilityLabel(part == "word" ? Text("Save word") : Text("Save sentence"))
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: large ? 9 : (small ? 4 : 2)) {
            HStack(spacing: 5) {
                Image(systemName: "sun.horizon.fill").symbolRenderingMode(.palette)
                    .foregroundStyle(accent, Color.orange).widgetAccentable()
                Text("Lingora").fontWeight(.semibold)
                Spacer()
                Text(item.editionDate ?? item.date, format: .dateTime.month(.twoDigits).day(.twoDigits))
                    .monospacedDigit()
            }.font(.system(size: small ? 11 : 12)).foregroundStyle(accent)
            Spacer(minLength: 0)
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(item.word).font(.system(size: large ? 35 : (small ? 22 : 25), weight: .medium, design: .serif))
                if !small { Text("/\(item.ipa)/").font(.system(size: large ? 14 : 12)).foregroundStyle(.secondary) }
                Spacer(minLength: 0)
                bookmark("word")
            }.lineLimit(1).minimumScaleFactor(0.68)
            Text("\(item.pos)  \(item.meaning)").font(.system(size: large ? 16 : (small ? 11 : 13)))
                .lineLimit(small ? 2 : 1).minimumScaleFactor(0.8)
            if large {
                Text(item.example).font(.system(size: 15)).foregroundStyle(.secondary).lineLimit(3)
            }
            Spacer(minLength: 0)
            Divider()
            Spacer(minLength: 0)
            if large {
                Label("Sentence of the day", systemImage: "quote.opening").font(.system(size: 13, weight: .semibold)).foregroundStyle(accent)
            }
            HStack(alignment: .top, spacing: 3) {
                Text(item.sentence).font(.system(size: large ? 22 : (small ? 14 : 17), weight: .medium, design: .serif))
                    .lineLimit(large || small ? 3 : 2).minimumScaleFactor(0.75).layoutPriority(1)
                Spacer(minLength: 0)
                bookmark("sentence")
            }
            if !small {
                Text(item.translation).font(.system(size: large ? 15 : 13))
                    .foregroundStyle(.secondary).lineLimit(large ? 2 : 1).minimumScaleFactor(0.8)
            }
            Spacer(minLength: 0)
        }.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    }
}

#if !PREVIEW && !DESKTOP
struct WidgetContent: View {
    let item: Lesson
    @Environment(\.widgetFamily) var family
    var body: some View {
        Group {
            if item.word.isEmpty {
                Label("Open Lingora to generate today’s lesson", systemImage: "sun.horizon")
            } else {
                DailyView(item: item, family: family)
            }
        }.containerBackground(for: .widget) { Sea() }
    }
}

@main
struct LingoraDaily: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "local.lingora.desktop.daily", provider: Provider()) { item in
            WidgetContent(item: item)
        }
        .configurationDisplayName("Lingora · Daily English")
        .description("Learn a word and a sentence every day.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    }
}
#endif
