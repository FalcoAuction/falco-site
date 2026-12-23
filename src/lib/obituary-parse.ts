// Reads family names and stated relationships out of obituary text Patrick
// pastes in. It only proposes: nothing is saved until he accepts a person.
// Obituary sites are never fetched; their terms generally forbid it.
//
// It proposes less rather than guess. A first name with no surname stays a
// first name, a name in parentheses is offered with what it might be, and
// anything it cannot read is listed as not read. Pure, no network, no storage.

export type ObitPerson = {
  name: string
  /** As stated in the text: "daughter", "stepson", "son-in-law", "spouse of Ann Reed". */
  relation: string
  deceased: boolean
  minor: boolean
  /** Words he should look at before accepting. */
  checks: string[]
  quote: string
}
export type ObitResult = { people: ObitPerson[]; unnamed: string[]; notRead: string[]; found: boolean }

export const OBIT_MAX = 20_000
const PEOPLE_MAX = 60
const QUOTE_MAX = 90

const COUNT = "(?:\\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|several|many|numerous)"
const LEAD_IN = `(?:and|by|are|is|also|including|with|his|her|their|the|a|an|loving|devoted|beloved|dear|dearest|faithful|cherished|precious|special|only|oldest|eldest|youngest|older|younger|adult|surviving|infant|minor|young|late|${COUNT})`
// Longest first, so "great-grandson" is not read as "grandson" or "son".
const RELATIONS: [string, string][] = [
  ["great[- ]?great[- ]?grand(?:children|child)", "great-great-grandchild"], ["great[- ]?grand(?:children|child)", "great-grandchild"], ["great[- ]?grandsons?", "great-grandson"], ["great[- ]?granddaughters?", "great-granddaughter"],
  ["step[- ]?grand(?:children|child)", "step-grandchild"], ["step[- ]?grandsons?", "step-grandson"], ["step[- ]?granddaughters?", "step-granddaughter"],
  ["grandsons?", "grandson"], ["granddaughters?", "granddaughter"], ["grand(?:children|child|kids)", "grandchild"], ["grandparents?", "grandparent"], ["grandmothers?", "grandmother"], ["grandfathers?", "grandfather"],
  ["step[- ]?sons?", "stepson"], ["step[- ]?daughters?", "stepdaughter"], ["step[- ]?(?:children|child)", "stepchild"], ["step[- ]?mother", "stepmother"], ["step[- ]?father", "stepfather"], ["step[- ]?brothers?", "stepbrother"], ["step[- ]?sisters?", "stepsister"],
  ["half[- ]?brothers?", "half-brother"], ["half[- ]?sisters?", "half-sister"],
  ["(?:sons?|son)[- ]in[- ]law", "son-in-law"], ["daughters?[- ]in[- ]law", "daughter-in-law"], ["mothers?[- ]in[- ]law", "mother-in-law"], ["fathers?[- ]in[- ]law", "father-in-law"], ["brothers?[- ]in[- ]law", "brother-in-law"], ["sisters?[- ]in[- ]law", "sister-in-law"],
  ["wife", "wife"], ["husband", "husband"], ["spouse", "spouse"], ["fianc[eé]e?", "fiance"], ["companion", "companion"], ["(?:life |domestic )?partner", "partner"], ["ex-?(?:wife|husband)|former (?:wife|husband)", "former spouse"],
  ["sons?", "son"], ["daughters?", "daughter"], ["children|child|kids", "child"], ["parents?", "parent"], ["mother", "mother"], ["father", "father"], ["mom", "mother"], ["dad", "father"],
  ["brothers?", "brother"], ["sisters?", "sister"], ["siblings?", "sibling"], ["great[- ]?nephews?", "great-nephew"], ["great[- ]?nieces?", "great-niece"], ["nephews?", "nephew"], ["nieces?", "niece"], ["aunts?", "aunt"], ["uncles?", "uncle"], ["cousins?", "cousin"], ["friends?", "friend"],
]
const REL = RELATIONS.map(([p]) => `(?:${p})`).join("|")
const relationOf = (word: string) => RELATIONS.find(([p]) => new RegExp(`^(?:${p})$`, "i").test(word))![1]
const SPOUSE = new Set(["wife", "husband", "spouse", "fiance", "partner", "companion"])

// Common pairs only. An unlisted pair is offered as "could be", never decided.
const NICK: Record<string, string> = { bill: "william", billy: "william", will: "william", bob: "robert", bobby: "robert", rob: "robert", jim: "james", jimmy: "james", jack: "john", johnny: "john", mike: "michael", dick: "richard", rick: "richard",
  chuck: "charles", charlie: "charles", tom: "thomas", tommy: "thomas", tim: "timothy", dan: "daniel", danny: "daniel", dave: "david", ed: "edward", eddie: "edward", joe: "joseph", joey: "joseph", ken: "kenneth", larry: "lawrence", steve: "steven", tony: "anthony", ben: "benjamin",
  sam: "samuel", betty: "elizabeth", beth: "elizabeth", liz: "elizabeth", peggy: "margaret", maggie: "margaret", patty: "patricia", pat: "patricia", trish: "patricia", debbie: "deborah", deb: "deborah", sue: "susan", susie: "susan", kathy: "katherine", katie: "katherine", kate: "katherine", becky: "rebecca", jenny: "jennifer", barb: "barbara", cindy: "cynthia", sandy: "sandra", vicky: "victoria", nancy: "ann", chris: "christopher" }

const PLACES = new Set(("alabama alaska arizona arkansas california colorado connecticut delaware florida georgia hawaii idaho illinois indiana iowa kansas kentucky louisiana maine maryland massachusetts michigan minnesota mississippi missouri montana nebraska nevada ohio oklahoma oregon pennsylvania tennessee texas utah vermont virginia washington wisconsin wyoming "
  + "tn al ak az ar ca co ct fl ga ky la ms nc sc va tx mo il in oh ny nj pa mi nashville memphis knoxville chattanooga murfreesboro clarksville franklin gallatin hendersonville lebanon").split(" "))
const TWO_WORD_PLACES = /^(?:north|south|west) (?:carolina|dakota|virginia)$|^new (?:york|jersey|mexico|hampshire)$|^rhode island$/i
const NOT_NAME = /\b(?:church|funeral|cemetery|god|lord|heaven|jesus|christ|savior|hospital|hospice|memorial|visitation|service|family|loved|others|host|many|several|numerous|extended|pets?|dogs?|cats?)\b/i
const PARTICLE = new Set(["de", "del", "la", "van", "von", "der", "den", "di", "da", "st."])
const TITLE = /^(?:(?:mr|mrs|ms|miss|dr|rev|reverend|bro|sis|sgt|lt|col|capt|maj|gen|pastor|elder|deacon|judge|hon)\.?\s+)+/i

/** Sentences, without breaking at "Mary A. Smith", "Rev. Smith" or "Smith Jr. and". */
function sentences(text: string): string[] {
  const out: string[] = []
  let start = 0
  for (const m of text.matchAll(/[.!?](?=\s+["“(]?[A-Z])/g)) {
    const word = text.slice(start, m.index).match(/([A-Za-z]+)$/)?.[1] ?? "", next = text.slice(m.index + 1).trimStart().match(/^[A-Za-z]+/)?.[0] ?? ""
    if (m[0] === ".") {
      if (/^[A-Z]$/.test(word) || /^(?:Mr|Mrs|Ms|Dr|Rev|Bro|Sis|Sgt|Lt|Col|Capt|Maj|Gen|St|Hon|Mt|Ft)$/.test(word)) continue
      if (/^(?:Jr|Sr)$/.test(word) && !/^(?:He|She|They|His|Her|A|An|The|In|Also|Survivors|Funeral|Memorial|Visitation|Services?|Arrangements|Those|Other)$/.test(next)) continue
    }
    out.push(text.slice(start, m.index + 1)); start = m.index + 1
  }
  out.push(text.slice(start))
  return out.map((s) => s.trim()).filter(Boolean)
}

const DIED_FIRST = "preceded in death by|predeceased by|preceded by|greeted in heaven by|reunited with"
const SURVIVED = "survived by|survivors include|survivors are|survivors:|surviving (?:are|is|him are|her are|include|to cherish)|leaves behind|left behind|(?:leaves|left) to cherish (?:his|her|their|the) memor(?:y|ies)|will be missed by|is mourned by"
const TRIGGER = new RegExp(`\\b(?:(${DIED_FIRST})|(${SURVIVED}))`, "gi")

/** Split at ; , "and" & outside parentheses, remembering what came before each piece. */
function pieces(region: string): { text: string; before: ";" | "," | "and" }[] {
  const out: { text: string; before: ";" | "," | "and" }[] = []
  let depth = 0, buf = "", before: ";" | "," | "and" = ";"
  const flush = (next: ";" | "," | "and") => { if (buf.trim()) { out.push({ text: buf.trim(), before }); before = next } else if (next !== "and" || before === ",") before = before === ";" ? ";" : next; buf = "" }
  for (let i = 0; i < region.length; i++) {
    const c = region[i]
    if (c === "(" || c === "[") depth++
    if (c === ")" || c === "]") depth = Math.max(0, depth - 1)
    if (!depth) {
      if (c === ";" || c === ",") { flush(c); continue }
      if (c === "&") { flush("and"); continue }
      const and = region.slice(i).match(/^\s(?:and|along with|as well as)\s/i)
      if (and) { flush("and"); i += and[0].length - 1; continue }
    }
    buf += c
  }
  flush(";")
  return out
}

function isName(s: string): boolean {
  const t = s.split(/\s+/)
  if (!s || t.length > 6 || /\d/.test(s) || NOT_NAME.test(s) || PLACES.has(s.toLowerCase().replace(/\.$/, "")) || TWO_WORD_PLACES.test(s)) return false
  return /^["“']?[A-Z]/.test(t[0]) && t.every((w) => /^["“'(]?[A-Z]/.test(w) || PARTICLE.has(w.toLowerCase()))
}
const last = (name: string) => { const t = name.replace(/\s+(?:Jr|Sr|II|III|IV)\.?$/i, "").split(/\s+/); return t.length > 1 ? t[t.length - 1] : "" }

type Read = { person: ObitPerson; spouse: ObitPerson | null }
/** One name with everything printed around it: (late), (Bob), nee Reed, (age 9), "of Dickson". */
function readName(input: string, relation: string, regionDeceased: boolean, surnames: Set<string>, quote: string): Read | null {
  let s = input, deceased = regionDeceased, minor = false, aged = false
  const checks: string[] = [], parens: { word: string; end: boolean }[] = []
  s = s.replace(/["“]([^"”]{1,20})["”]/g, "").replace(/\(\s*(?:the\s+)?(?:late|deceased)\s*\)/gi, () => { deceased = true; return " " })
  s = s.replace(/^\s*(?:the\s+)?late\s+/i, () => { deceased = true; return "" })
  s = s.replace(/\(([^)]*)\)/g, (all, inner: string, at: number, whole: string) => { parens.push({ word: inner.trim(), end: !whole.slice(at + all.length).replace(/^[\s.]+/, "").match(/^[A-Z]/) }); return " " })
  s = s.replace(/[,\s]+(?:n[eé]e|born|formerly)\s+([A-Z][\w'-]+).*$/, (_, maiden: string) => { checks.push(`Maiden name printed: ${maiden}`); return "" })
  s = s.replace(/[,\s]+(?:age|aged)\s+(\d{1,2})\b.*$/i, (_, n: string) => { aged = true; if (+n < 18) minor = true; return "" })
  // "Ann Reed of Dickson", "Ann Reed who lives in Dickson": the place is dropped, never the name.
  s = s.replace(/\s+(?:of|from|who|whom|in|at|all of|both of)\s+.*$/, "").replace(/^the\s+former\s+/i, "").replace(TITLE, "").replace(/\s+/g, " ").replace(/[\s.:,]+$/, "").trim()
  if (!isName(s)) return null
  let spouse: ObitPerson | null = null
  for (const { word, end } of parens) {
    const w = word.replace(/^(?:and\s+)?(?:his |her )?(?:spouse|wife|husband)\s+/i, ""), stated = w !== word, age = word.match(/^(?:age[d]?\s*)?(\d{1,2})$/i)
    if (age) { aged = true; if (+age[1] < 18) minor = true; continue }
    const maiden = word.match(/^(?:n[eé]e|born|maiden name)\s+([A-Z][\w'-]+)/i)
    if (maiden) { checks.push(`Maiden name printed: ${maiden[1]}`); continue }
    if (/\blate\b|deceased/i.test(word) && isName(w.replace(/^(?:the\s+)?late\s+/i, ""))) {
      const n = w.replace(/^(?:the\s+)?late\s+/i, "")
      spouse = { name: n, relation: `possible spouse of ${s}`, deceased: true, minor: false, checks: ["Name in parentheses. Could be a spouse"], quote }
      continue
    }
    if (!isName(w)) { if (w) checks.push(`Printed in parentheses: ${w.slice(0, 40)}`); continue }
    const first = s.split(" ")[0].toLowerCase(), one = w.toLowerCase()
    if (!stated && (NICK[one] === first || NICK[first] === one)) { checks.push(`Also called ${w}`); continue }
    if (!stated && surnames.has(one)) { checks.push(`${w} in parentheses matches a family surname, so it is likely a maiden name`); continue }
    checks.push(stated ? `Spouse printed: ${w}` : `${w} is in parentheses. Could be a spouse, a nickname or a maiden name`)
    const family = !w.includes(" ") && !end && last(s) ? ` ${last(s)}` : ""
    spouse = { name: w + family, relation: `${stated ? "" : "possible "}spouse of ${s}`, deceased: false, minor: false,
      checks: [stated ? "Surname not printed" : `Name in parentheses beside ${s}. Could be a spouse, a nickname or a maiden name`, ...(family && !stated ? ["Surname assumed from the shared last name"] : [])], quote }
  }
  if (!s.includes(" ")) checks.push("Only one name is printed")
  if (minor) checks.push("Under 18 as printed")
  else if (!aged && /grandchild|grandson|granddaughter/.test(relation)) checks.push("Age not printed. May be under 18")
  return { person: { name: s, relation, deceased, minor, checks, quote }, spouse }
}

export function parseObituary(input: string): ObitResult {
  const text = input.slice(0, OBIT_MAX).replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, " ").replace(/,\s*(Jr|Sr|II|III|IV)\b/g, " $1").trim()
  const people: ObitPerson[] = [], unnamed: string[] = [], notRead: string[] = []
  let found = false
  // Surnames printed as somebody's last name, to tell a maiden name from a spouse.
  const surnames = new Set<string>()
  for (const m of text.matchAll(/\b[A-Z][a-z'-]+(?:\s+\([^)]*\))?(?:\s+[A-Z]\.?)?\s+([A-Z][a-z'-]{2,})\b(?!\s+(?:\(|[A-Z]))/g)) surnames.add(m[1].toLowerCase())

  const put = (p: ObitPerson) => {
    const had = people.find((x) => x.name.toLowerCase() === p.name.toLowerCase() && x.relation === p.relation)
    if (had) { had.deceased ||= p.deceased; had.minor ||= p.minor } else if (people.length < PEOPLE_MAX) people.push(p)
  }

  for (const sentence of sentences(text)) {
    const marks = [...sentence.matchAll(TRIGGER)]
    marks.forEach((mark, i) => {
      found = true
      const died = !!mark[1]
      const region = sentence.slice(mark.index + mark[0].length, marks[i + 1]?.index ?? sentence.length).replace(/[.!?]+$/, "")
        .replace(/\b(?:and\s+)?(?:he|she|they)\s+(?:was|were|is|are)\s*(?:also\s*)?$/i, "")
      let group = "", pendingAside = "", minorGroup = false, lateGroup = false, previous: ObitPerson | null = null
      let list: ObitPerson[] = [], counted = ""
      const closeList = () => {
        // "two sons" is only worth listing when no names follow it.
        if (counted && !list.length) unnamed.push(counted)
        counted = ""
        // "John, Mary and Bob Reed": the shared surname is pointed out, never filled in.
        const shared = list.length > 1 ? last(list[list.length - 1].name) : ""
        if (shared) for (const p of list.slice(0, -1)) if (!p.name.includes(" ")) p.checks.push(`The list ends with the surname ${shared}, which may be shared`)
        list = []
      }
      for (const piece of pieces(region)) {
        const quote = piece.text.slice(0, QUOTE_MAX)
        const head = piece.text.match(new RegExp(`^((?:${LEAD_IN}\\s+)*)(${REL})\\b(?:\\s+of\\s+(?:more than |over |almost |nearly )?(?:\\d+|[a-z-]+)(?: [a-z-]+)? years?)?(?:\\s+(?:is|are|was|were|include|including))?\\s*[:,]?\\s*(.*)$`, "i"))
        let rest = piece.text, relation = group, aside = false
        if (head) {
          const named = relationOf(head[2]), lead = head[1].toLowerCase()
          rest = head[3]
          // "son John Reed and his wife, Mary": the wife is John's, not the deceased's.
          aside = SPOUSE.has(named) && piece.before === "and" && /\b(?:his|her|their)\b/.test(lead) && !!previous && !SPOUSE.has(previous.relation) && !died
          if (aside) relation = `${named} of ${previous!.name}`
          else { closeList(); group = relation = named; minorGroup = /\b(?:minor|infant|young)\b/.test(lead); lateGroup = /\blate\b/.test(lead) }
          if (!rest || !/[A-Z]/.test(rest)) {
            if (aside) pendingAside = relation
            else if (new RegExp(`\\b${COUNT}\\b`, "i").test(lead) || rest) counted = quote
            continue
          }
        } else if (pendingAside) { relation = pendingAside; aside = true }
        pendingAside = ""
        if (!relation) { if (/[A-Z]/.test(rest)) notRead.push(quote); continue }
        const read = readName(rest, relation, died || (lateGroup && !aside), surnames, quote)
        if (!read) {
          const bare = rest.replace(/^(?:all |both )?(?:of|from)\s+/i, "").replace(/\.$/, "")
          if (/[A-Z]/.test(rest) && !PLACES.has(bare.toLowerCase()) && !TWO_WORD_PLACES.test(bare)) notRead.push(quote)
          else if (new RegExp(`^(?:a host|${COUNT})\\b`, "i").test(rest)) unnamed.push(quote)
          continue
        }
        if (minorGroup && !aside && !read.person.minor) { read.person.minor = true; read.person.checks.push("Under 18 as printed") }
        if (aside) read.person.checks.push(`Read as married to ${previous!.name}. Could be the spouse of the person who died`)
        put(read.person)
        if (read.spouse) put(read.spouse)
        if (!aside) { previous = read.person; list.push(read.person) }
      }
      closeList()
    })
  }
  return { people, unnamed: [...new Set(unnamed)].slice(0, 20), notRead: [...new Set(notRead)].slice(0, 20), found }
}
