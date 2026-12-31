// Each group contains four alternatives of the same part of speech.
// Ranges are ranks in our ECDICT snapshot, not proficiency levels.
const groups: Record<string, string>[][] = [
  [
    {
      reduce: 'To ___ costs, the team stopped paying for unused software.',
      replace: 'We need to ___ the broken screen with a new one.',
      protect: 'A strong password helps ___ your account from strangers.',
      compare: 'Open both files side by side to ___ the two versions.',
    },
    {
      accept: 'I decided to ___ the offer and start work on Monday.',
      avoid: 'We left early to ___ the worst of the traffic.',
      prevent: 'This lock should ___ anyone from opening the gate.',
      explain: 'Could you ___ how this device works in simpler terms?',
    },
    {
      common: 'This spelling mistake is so ___ that almost everyone makes it.',
      rare: 'The bird is so ___ that only six have ever been seen.',
      similar: 'Their voices sound so ___ that I often confuse them.',
      private: 'Please keep our conversation ___ and tell no one else.',
    },
    {
      risk: 'Wearing a helmet lowers the ___ of a serious head injury.',
      evidence: 'The fingerprints were the strongest ___ against the suspect.',
      source: 'The pipe under the sink was the ___ of the leak.',
      goal: 'Our long-term ___ is to run the entire building on solar power.',
    },
  ],
  [
    {
      adapt: 'The birds had to ___ to a much colder climate.',
      reject: 'The machine will ___ a damaged coin and return it to you.',
      restore: 'Use the backup to ___ the files you lost.',
      monitor: 'Nurses ___ his heart rate continuously to spot sudden changes.',
    },
    {
      anticipate: 'We ___ higher demand next month, so we ordered extra stock.',
      negotiate: 'Both sides agreed to sit down and ___ a better deal.',
      retain: 'The soil can ___ moisture for weeks without rain.',
      withdraw: 'You can ___ cash from this machine using your bank card.',
    },
    {
      temporary: 'This is a ___ fix until the new part arrives.',
      reluctant: 'She was ___ to speak in public but finally agreed.',
      identical: 'The two copies are ___ down to the last comma.',
      mutual: 'Both teams respect each other. The feeling is ___.',
    },
    {
      incentive: 'A cash bonus gave staff an extra ___ to finish early.',
      obstacle: 'The biggest ___ to our progress was a lack of funding.',
      feedback: 'We asked users for ___ on what worked and what needed fixing.',
      consensus: 'After hours of debate, everyone agreed and we reached a ___.',
    },
  ],
  [
    {
      postpone: 'The storm forced us to ___ the match until next week.',
      verify: 'Call the bank directly to ___ that the message is genuine.',
      delegate: 'A good manager knows which tasks to ___ to other team members.',
      discard: 'Please ___ any spoiled fruit in the compost bin.',
    },
    {
      clarify: 'Could you ___ what you meant by that confusing remark?',
      withstand: 'This bridge was built to ___ winds of up to 150 miles per hour.',
      conceal: 'He wore dark glasses to ___ his identity from the crowd.',
      provoke: 'The comment was designed to ___ an angry reaction.',
    },
    {
      scarce: 'After months without rain, drinking water became ___.',
      fragile: 'Handle the glass with care because it is extremely ___.',
      explicit: 'The instructions were ___ and left nothing to guesswork.',
      skeptical: 'She remained ___ of the claim and asked for stronger proof.',
    },
    {
      discrepancy: 'The auditor noticed a ___ between the invoice and the amount paid.',
      dilemma: 'Choosing between two equally painful options put us in a real ___.',
      deadline: 'If we miss the ___, the committee will reject our application as late.',
      surplus: 'We grew more than we could eat and donated the ___ to a food bank.',
    },
  ],
  [
    {
      mitigate: 'Flood barriers can ___ the damage caused by rising water.',
      scrutinize: 'The editor will ___ every line for even the smallest errors.',
      mediate: 'An impartial third party agreed to ___ the dispute.',
      infer: 'From the wet pavement, we can ___ that it rained recently.',
    },
    {
      resilient: 'The community was remarkably ___ and recovered quickly after the flood.',
      obsolete: 'New technology made the old equipment ___, and nobody uses it now.',
      ambiguous: 'The wording was ___ and could be read in two different ways.',
      meticulous: 'Her notes were so ___ that even the smallest detail was recorded.',
    },
    {
      candid: 'I asked for a ___ opinion, even if the truth might hurt.',
      plausible: 'His explanation sounded ___ enough to believe, despite the lack of proof.',
      tentative: 'Our plans are still ___ and may change before Friday.',
      tedious: 'Entering thousands of numbers by hand was a ___ and boring task.',
    },
    {
      milestone: 'Our first profitable month marked a major ___ in our growth.',
      empathy: 'Her ability to feel what others felt showed remarkable ___.',
      friction: 'Oil reduces ___ between the moving parts of an engine.',
      anomaly: 'One freezing day in a month of record heat was a statistical ___.',
    },
  ],
  [
    {
      condense: 'Can you ___ this ten-page report into a single paragraph?',
      rectify: 'We refunded the extra charge to ___ our billing error.',
      expedite: 'We paid for express delivery to ___ the shipment.',
      rescind: 'The board voted to ___ its earlier decision and cancel the ban.',
    },
    {
      abstain: 'With a personal stake in the outcome, I chose to ___ from voting.',
      fluctuate: 'Prices ___ throughout the day, rising and falling every few minutes.',
      stagnate: 'Without fresh investment, growth may ___ and stall completely.',
      deviate: 'Drivers must not ___ from the approved route, even for a shortcut.',
    },
    {
      impartial: 'A judge must remain ___ and favor neither side.',
      redundant: 'The second sentence repeats the first, making it ___.',
      negligible: 'The difference was so small that its effect was ___.',
      tenacious: 'Despite ten rejections, the ___ writer kept submitting her novel.',
    },
    {
      complacent: 'Years of easy wins made us ___, and we stopped preparing properly.',
      monotonous: 'The unchanging hum of the engine was so ___ it put me to sleep.',
      exhaustive: 'The search was ___, covering every room and every hiding place.',
      impeccable: 'His timing was ___, with every note landing exactly on the beat.',
    },
  ],
]

export const bands = ['1-2k', '2-4k', '4-7k', '7-12k', '12k+']
export const maxCount = groups.flat().length

export const bank = groups.flatMap((sets, band) =>
  sets.map((group) => ({
    band,
    words: Object.keys(group),
    sentences: group,
  })),
)

export type Question = { band: number; answer: string; choices: string[]; sentence: string }

export function shuffle<T>(items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[items[i], items[j]] = [items[j], items[i]]
  }
  return items
}

export function draw(count: number): Question[] {
  if (!Number.isInteger(count) || count < 1 || count > maxCount) throw Error('Invalid test length')
  const pools = bands.map((_, i) => shuffle(bank.filter((group) => group.band === i)))
  const questions: Question[] = []
  while (questions.length < count) {
    for (const pool of shuffle([...pools])) {
      const { words, band, sentences } = pool.pop()!
      const answer = words[Math.floor(Math.random() * words.length)]
      questions.push({ band, answer, choices: shuffle([...words]), sentence: sentences[answer] })
      if (questions.length === count) break
    }
  }
  return questions
}

// Only accept a single printable English sentence with one gap and no leaked option.
export function validSentence(value: unknown, choices: string[]): value is string {
  return (
    typeof value === 'string' &&
    value.length >= 20 &&
    value.length <= 150 &&
    /^[A-Z][A-Za-z0-9 ,.'?!":;()%-]*\b___\b[A-Za-z0-9 ,.'?!":;()%-]*[.?!]$/.test(value) &&
    !choices.some((word) =>
      value
        .toLowerCase()
        .split(/[^a-z]+/)
        .includes(word),
    )
  )
}
