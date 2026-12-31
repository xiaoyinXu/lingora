import { bank, shuffle, validSentence } from './quiz.js'

export type Exercise = { answer: string; sentence: string; hint: string }
export type Reading = { genre: string; title: string; body: string; questions: Exercise[] }
const q = (answer: string, sentence: string, hint: string) => ({ answer, sentence, hint })
const article = (
  genre: string,
  title: string,
  body: string,
  ...questions: Exercise[]
): Reading => ({ genre, title, body, questions })

// Every four questions use four different choice sets. Each five pairs cover all ranks twice.
export const library = [
  article(
    'Incident report',
    'The checkout failures we could not reproduce',
    'During a routine deployment, the payments team noticed a sudden rise in checkout errors. The failures were intermittent, and even replaying the same request rarely produced the same result.\n\nA closer look at the logs revealed a pattern. Every failed request had waited for an inventory update during peak hours. On a quiet test server, that delay was almost impossible to recreate.\n\nWith orders still arriving, shutting down the whole site was out of the question. The engineers kept the previous version running overnight. Before releasing the fix, they would replay a full hour of traffic against both versions and check how long each one took to respond.',
    q(
      'postpone',
      'The team decided to ___ the rollout until the fix had been tested under heavy load.',
      'The release is still on the calendar, but it will happen at a later date.',
    ),
    q(
      'compare',
      'To spot a difference, the engineers needed to ___ the response times of the two versions.',
      'Think of putting two measurements side by side.',
    ),
  ),
  article(
    'Pull request',
    'A smaller cache for the search service',
    'The search service used to keep every recent query in memory for an hour. This worked well until a few large customers started running automated searches. Most of their queries never appeared twice, yet each one occupied space that other customers needed.\n\nAs a result, familiar searches became slower just when traffic was at its highest. This patch sets a limit on the number of entries. When the cache fills up, the service removes the entry that has gone unused the longest.\n\nThe author has documented every test case. Once the change goes live, the team will track memory use and response times for a week before raising the limit.',
    q(
      'monitor',
      'After the patch goes live, the team will ___ memory usage for seven days.',
      'They will watch the same measurement over time.',
    ),
    q(
      'meticulous',
      'The reviewer praised the ___ test notes, which covered even the smallest edge cases.',
      'The writer paid close attention to every detail.',
    ),
  ),
  article(
    'Field notes',
    'When should a committee member step aside?',
    'A small town asked five residents to choose a design for its new library. At the first meeting, one member recognized a drawing by a former business partner. She told the committee about the connection and offered to leave the room before the vote.\n\nAnother member argued that knowing the architect might help her assess the design. A third asked what facts supported the claim that the building would cost less to maintain.\n\nPersonal experience alone was not enough to settle the question. The group eventually agreed to request energy bills from similar buildings. The member with the personal connection helped gather the documents but cast no vote.',
    q(
      'abstain',
      'To avoid a conflict of interest, one member chose to ___ from voting.',
      'She took part in the meeting but did not vote.',
    ),
    q(
      'evidence',
      'The committee wanted concrete ___ to support the claim about lower energy costs.',
      'The bills could show whether the savings were real.',
    ),
  ),
  article(
    'Business email',
    'Before we renew the contract',
    'Thank you for sending the proposal. The shorter delivery window looks promising, especially for stores that run out of stock before the weekend. I am less certain about the claim that returns will fall by half. The pilot included only two stores, and neither sells our most frequently returned products.\n\nCould you share the full results by Friday? I would also like to hear from the people who handled the deliveries. They may have noticed problems that never made it into the weekly reports.\n\nOnce we have their comments, we can decide whether to extend the pilot to another region.',
    q(
      'skeptical',
      'The buyer was ___ about the predicted drop in returns and wanted more proof.',
      'A confident claim has left the reader with doubts.',
    ),
    q(
      'feedback',
      'Before signing, the buyer asked delivery staff for ___ on the pilot.',
      'The buyer wants to know what worked and what went wrong.',
    ),
  ),
  article(
    'Daily briefing',
    'A railway reconnects two coastal towns',
    'For the first time in nearly a decade, a passenger train crossed the river just after sunrise. Repairs to the old bridge had taken much longer than expected. A shortage of steel held up construction, and spring floods washed away a temporary road.\n\nTo save time, the railway arranged for the last shipment of parts to travel by air. Crews then worked in shifts to complete the safety checks.\n\nThe journey itself took less than twenty minutes. The first crossing was only one step toward a regular service. The railway still needs to train local drivers and agree on a timetable with the freight operators.',
    q(
      'milestone',
      'The first successful crossing marked a major ___ in the reopening of the line.',
      'It was a significant point on the way to a larger goal.',
    ),
    q(
      'expedite',
      'The railway paid extra to ___ delivery of the final parts.',
      'The parts needed to arrive sooner than usual.',
    ),
  ),
  article(
    'Engineering blog',
    'The cost of an extra retry',
    'When a request times out, sending it again sounds like a sensible response. A brief network failure might have interrupted the first attempt. But if the server is already busy, thousands of immediate retries can turn a small delay into a much longer outage.\n\nOur first change was to wait a little longer after each failed attempt. Then we added a small random delay so that clients would not all return at once.\n\nThe busiest servers recovered in seconds rather than minutes. We also rewrote the error messages. A client now knows whether to try again later or correct the request before sending it back.',
    q(
      'avoid',
      'Clients wait for different lengths of time to ___ a second wave of traffic.',
      'The aim is to keep an unwanted event from happening.',
    ),
    q(
      'clarify',
      'The new messages ___ whether a client should try again or change its request.',
      'They make an uncertain situation easier to understand.',
    ),
  ),
  article(
    'Incident report',
    'A rehearsal that changed the plan',
    'At first the operations team hesitated to run a recovery drill during business hours. Even a short interruption could affect hundreds of customers. Instead, the engineers built a temporary copy of the service and directed a small amount of recorded traffic to it.\n\nHalfway through the exercise, the backup server stopped accepting connections. An expired certificate had gone unnoticed because the server was rarely used.\n\nFor once, the interruption had taught them something without costing a single sale. The team renewed the certificate and added an automatic check. The next drill will include a second backup so that a single failure has less impact on the rest of the system.',
    q(
      'reluctant',
      'The engineers were initially ___ to run a drill that could disrupt customer traffic.',
      'They had reservations about going ahead.',
    ),
    q(
      'mitigate',
      'A second backup should help ___ the impact of another failure.',
      'It cannot prevent the failure itself, but it can limit the damage.',
    ),
  ),
  article(
    'Essay',
    'The value of changing your mind',
    'A friend once told me that he kept a notebook of predictions he had made with great confidence. Every few months he opened it and checked what had actually happened. He was surprised by how often he remembered his mistakes as reasonable guesses and his successes as obvious truths.\n\nHe asked a colleague to review the entries without knowing which predictions were his. The results were less flattering but far more useful.\n\nThat small experiment became an annual habit. It is easy to say that we welcome criticism. It is much harder to arrange our lives so that someone has the chance to prove us wrong.',
    q(
      'impartial',
      'To keep the review ___, he hid the names of the people who made each prediction.',
      'The reviewer should not favor a friend.',
    ),
    q(
      'rare',
      'A perfect set of predictions was so ___ that it happened only once in ten years.',
      'Look at how seldom the event occurred.',
    ),
  ),
  article(
    'Business email',
    'Moving the archive to a new home',
    'We have agreed to move the research archive before the end of June. The new system can store every original document, but the search index will need to be rebuilt. While that work is in progress, staff can still read the old copies.\n\nPlease do not delete any files from the current system. We need both versions for at least six weeks in case we discover missing pages.\n\nI will send a short progress report each Friday. Our contract with the old provider ends in August. If we finish the move by June, we will have enough time to check the files without paying for another year.',
    q(
      'deadline',
      'The team must meet the June ___ to leave enough time for checks.',
      'This is the latest date by which the move must be finished.',
    ),
    q(
      'retain',
      'The team will ___ the original files for at least six weeks.',
      'The files must remain available after the move.',
    ),
  ),
  article(
    'Daily briefing',
    'Why the night sky grew brighter',
    'Residents of a mountain village reported an unusual glow above the western ridge. A nearby stadium had recently installed new lights, and many people assumed that the two events were connected. The explanation sounded reasonable until a local teacher checked the dates.\n\nThe glow had appeared on several nights when the stadium was closed. A group of students began collecting photographs, weather reports and records from nearby businesses. They checked every possible light source within ten miles.\n\nThe unexpected result was a useful lesson in cause and effect. In the end, low clouds had reflected light from a distant greenhouse. The stadium had simply opened at the same time.',
    q(
      'plausible',
      'The stadium theory initially sounded ___ because the dates seemed to match.',
      'It seemed believable before anyone checked the records.',
    ),
    q(
      'exhaustive',
      'The students carried out an ___ search that covered every possible local source.',
      'They left no possibility unexplored.',
    ),
  ),
]

export function groupFor(word: string) {
  const group = bank.find((g) => g.words.includes(word))
  if (!group) throw Error('Unknown word')
  return group
}
export function readingPlan(count: number) {
  if (!Number.isInteger(count) || count < 1 || count > library.length * 2)
    throw Error('Invalid test length')
  const halves = [library.slice(0, 5), library.slice(5)]
  // Each cycle visits the five frequency bands twice, once per five questions.
  const plan = shuffle(halves).flatMap((set) => {
    const start = Math.floor(Math.random() * set.length)
    const ordered = set.slice(start).concat(set.slice(0, start))
    const first = new Set(
      ordered.slice(0, 2).flatMap((item) => item.questions.map((q) => groupFor(q.answer).band)),
    )
    const third = ordered[2]
    const questions = [...third.questions]
    if (first.has(groupFor(questions[0].answer).band)) questions.reverse()
    ordered[2] = { ...third, questions }
    return ordered
  })
  return plan
    .slice(0, Math.ceil(count / 2))
    .map((item, i) => ({ ...item, questions: item.questions.slice(0, count - 2 * i) }))
}

const prose = (s: unknown, min: number, max: number): s is string =>
  typeof s === 'string' &&
  s.length >= min &&
  s.length <= max &&
  /^[ -~]+$/.test(s) &&
  !/[!-~]{31}/.test(s)
export function validReading(r: Reading, words: string[]) {
  if (
    !r ||
    !prose(r.title, 5, 75) ||
    typeof r.body !== 'string' ||
    !Array.isArray(r.questions) ||
    r.questions.length !== words.length
  )
    return false
  const body = r.body.replaceAll('\n', ' ')
  const count = body.trim().split(/\s+/).length
  if (!prose(body, 300, 1250) || count < 100 || count > 200 || r.body.split('\n').length > 9)
    return false
  const options = words.flatMap((w) => groupFor(w).words)
  const leaks = (s: string) =>
    s
      .toLowerCase()
      .split(/[^a-z]+/)
      .some((w) => words.includes(w))
  return (
    !leaks(r.title + ' ' + body) &&
    r.questions.every(
      (q, i) =>
        q?.answer === words[i] &&
        validSentence(q.sentence, options) &&
        prose(q.hint, 14, 160) &&
        !leaks(q.hint),
    )
  )
}
