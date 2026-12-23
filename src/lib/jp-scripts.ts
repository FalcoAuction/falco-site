// What Patrick says for JP Pro. Each lead type has a general script, and a lead
// with its own plan (written for that job, kept in the database) uses that
// instead. Pure text, no lead data. Patrick only books the
// visit. JP prices the work, so no script quotes a number or a date.

export type ScriptKind = "builder" | "restoration" | "homeowner" | "flipper" | "sub" | "permit_owner" | "roof"
/** One job's own script: what to open with, what we still need to find out, and the likely pushback. */
export type Plan = { saw: string; ask: string; find: { label: string; ask: string }[]; they: string; say: string }
export type ScriptLead = { script: string; first_name: string; ask_for: string; street: string; job: string; opener: string; name: string; plan?: Plan | null }
export type CallScript = { goal: string; hit: string[]; steps: { label: string; say: string }[]; pushback: { they: string; say: string }[]; voicemail: string }
/** `result` is what tapping the text logs. */
export type TextScript = { title: string; when: string; body: string; result: "texted" | "text_reply" | "text_visit" }

export const ALWAYS = [
  "Never quote a price or promise a date. JP does that at the visit.",
  "Do not say licensed or insured until JP confirms both.",
  "If they say stop, press Do not contact and leave them alone.",
]

export const SCRIPT_LABELS: Record<ScriptKind, string> = {
  builder: "Builders and remodelers", restoration: "Restoration companies", homeowner: "Homeowners running their own job",
  flipper: "Flippers who just bought", sub: "Contractor already on the job", permit_owner: "Owner with a contractor", roof: "Old commercial roofs",
}

const PAID = { they: "How do you get paid?", say: "JP pays me if they get the job. It costs you nothing to talk to me." }
const WHO = { they: "Where did you get my number?", say: "The job is in public records and I looked up a number for it. If you'd rather I not call, I'll take you off my list right now." }
const SIGN = "This is Patrick with JP Pro Services."

/** The general script, with the job's own opening, questions and pushback worked in. */
export function callScript(l: ScriptLead): CallScript {
  const base = generalScript(l), p = l.plan
  if (!p) return base
  const hi = l.first_name && !["builder", "restoration", "sub", "roof"].includes(l.script) ? `Hi ${l.first_name}` : "Hi"
  return {
    goal: base.goal,
    hit: [...p.find.map((f) => f.label), base.goal.replace(/\.$/, "")],
    steps: [
      base.steps[0],
      { label: "Why you're calling", say: `${p.saw} ${p.ask}` },
      ...p.find.map((f) => ({ label: `Find out: ${f.label}`, say: f.ask })),
      ...base.steps.slice(base.steps.findIndex((s) => s.label === "Close")),
    ],
    pushback: [{ they: p.they, say: p.say }, ...base.pushback.filter((b) => b.they !== p.they)],
    voicemail: `${hi}, this is Patrick with JP Pro Services. ${p.saw} ${p.ask} Call or text me at [YOUR NUMBER]. Thanks.`,
  }
}

function generalScript(l: ScriptLead): CallScript {
  const first = l.first_name || "there", street = l.street || "your street", job = l.job || "your project"
  const person = l.ask_for || "whoever hires the subs"
  const isPerson = /^[A-Z][a-z]+ [A-Z]/.test(person)
  const askFor = isPerson ? `Is ${person.split(/,| or /)[0]} around?` : "Who handles your subs?"
  switch (l.script as ScriptKind) {
    case "builder": return {
      goal: "One job to bid, or 15 minutes with JP.",
      hit: ["Get to the person who hires subs", "Ask which trade is hardest to get right now", "Ask for the next job JP can price", "Get an email for plans"],
      steps: [
        { label: "Open", say: `Hi, this is Patrick with JP Pro Services, a local exterior and trades crew. ${askFor}` },
        { label: "Why you're calling", say: "I saw you've got several jobs going in Davidson County. I'm not asking you to replace anybody." },
        { label: "The question", say: "Which trade is hardest to get to show up right now?" },
        { label: "When JP does that trade", say: "That's one we do. Is there a job coming up we could price?" },
        { label: "Close", say: "Can you send me the plans, or should I set up 15 minutes with JP this week?" },
      ],
      pushback: [
        { they: "We have our guys.", say: "Makes sense. Could we be your backup when one of them can't make it?" },
        { they: "Send me your info.", say: "Will do. What's the next job you'd want a number on?" },
        { they: "What do you charge?", say: "JP prices it off the plans. Can you send me a set?" }, PAID,
      ],
      voicemail: "Hi, this is Patrick with JP Pro Services. We're a local crew for roofing, siding, windows and drywall. If one of your subs is running behind, we'd like to price the next job. My number is [YOUR NUMBER]. Thanks.",
    }
    case "restoration": return {
      goal: "Get JP on the sub list and get one rebuild to bid.",
      hit: ["Find who hires subs for rebuilds", "Ask where they are short on crews", "Get the paperwork list", "Ask how fast they pay", "Ask for one rebuild to price"],
      steps: [
        { label: "Open", say: `Hi, this is Patrick with JP Pro Services. ${isPerson ? askFor : "Who hires the subs for your rebuilds?"}` },
        { label: "What JP does", say: "We do roofing, siding, windows, electric, plumbing and drywall. I'd like to get us on your sub list." },
        { label: "The question", say: "Where are you short on crews right now?" },
        { label: "Paperwork", say: "What do you need from us to get approved, and how fast do you pay subs?" },
        { label: "Close", say: "Do you have a rebuild coming up that we could price?" },
      ],
      pushback: [
        { they: "We use our own crews.", say: "Got it. Who do you call when you get three fires in one week?" },
        { they: "Fill out the form online.", say: "Will do today. Who should I follow up with once it's in?" },
        { they: "What do you charge?", say: "JP prices it off your scope. Can you send me one?" }, PAID,
      ],
      voicemail: "Hi, this is Patrick with JP Pro Services. We do roofing, siding, windows and drywall, and we'd like to be on your sub list for rebuilds. Call me at [YOUR NUMBER] and tell me what paperwork you need. Thanks.",
    }
    case "homeowner": return {
      goal: "Book a time for JP to come look.",
      hit: ["Say you saw the permit in public records", "Ask what they are doing and what they are hiring out", "Ask when they want it done", "Offer two times for JP to come by"],
      steps: [
        { label: "Open", say: `Hi, is this ${first}? ${SIGN}` },
        { label: "Why you're calling", say: l.opener || `I saw in the public permit records that you're planning ${job} on ${street}. Do you already have someone doing the work?` },
        { label: "Find the open part", say: "Which parts are you doing yourself, and which are you hiring out?" },
        { label: "Timing", say: "When do you want it done?" },
        { label: "Close", say: "JP can come look and give you a price. You don't owe anything for that. Which is better, Tuesday or Thursday?" },
      ],
      pushback: [
        { they: "I've got it covered.", say: "Good to hear. Any part you still need somebody for? If not, good luck with it." },
        { they: "I'm just getting prices.", say: "Perfect. JP can be one of them. What day works for a quick look?" },
        { they: "How much?", say: "JP has to see it first. The visit is free." }, WHO, PAID,
      ],
      voicemail: `Hi ${first}, this is Patrick with JP Pro Services. I'm calling about ${job} on ${street}. If you still need someone for any part of it, JP can come look and give you a price. My number is [YOUR NUMBER]. Thanks.`,
    }
    case "flipper": return {
      goal: "Get JP a walkthrough before they line up crews.",
      hit: ["Mention the house they just bought", "Ask if they are renovating, renting or reselling", "Ask which trades they already have", "Book a walkthrough", "Ask what they are buying next"],
      steps: [
        { label: "Open", say: `Hi, is this ${first}? ${SIGN}` },
        { label: "Why you're calling", say: l.opener || `I saw you picked up the house on ${street}. Do you have your crews lined up?` },
        { label: "Find the open part", say: "Which trades do you already have, and which do you still need?" },
        { label: "Close", say: "JP can walk it and give you one price. What day are you at the house?" },
        { label: "Before you hang up", say: "Do you have another one coming up after this?" },
      ],
      pushback: [
        { they: "I have a contractor.", say: "Makes sense. Want a second price on just the roof or windows?" },
        { they: "It's a rental, it doesn't need much.", say: "Who handles repairs on your rentals now?" },
        { they: "Send me your pricing.", say: "JP prices it at the house. It takes one quick visit." }, WHO, PAID,
      ],
      voicemail: `Hi ${first}, this is Patrick with JP Pro Services. I saw you picked up the house on ${street}. If you need a crew for the roof, windows, siding or drywall, JP can walk it and give you a price. My number is [YOUR NUMBER]. Thanks.`,
    }
    case "sub": return {
      goal: "Get the trade list for this job and a bid date.",
      hit: ["Name the job", "Ask which trades are still open", "Get the scope or plans", "Ask when bids are due", "Ask what else they have coming"],
      steps: [
        { label: "Open", say: `Hi, this is Patrick with JP Pro Services. Who's running the job on ${street}?` },
        { label: "Why you're calling", say: l.opener || `Are you still taking bids on ${street}?` },
        { label: "Find the open part", say: "Which trades are still open, and when do you need prices?" },
        { label: "Close", say: "Can you send me the scope today? I'll get JP out there this week." },
      ],
      pushback: [
        { they: "We're all set on that one.", say: "No problem. What do you have starting next?" },
        { they: "We do it in house.", say: "Got it. Who do you call when you're overbooked?" },
        { they: "What do you charge?", say: "JP prices it off the scope. Can you send it over?" }, PAID,
      ],
      voicemail: `Hi, this is Patrick with JP Pro Services. I'm calling about your job on ${street}. If you still need subs, we'd like to price it. My number is [YOUR NUMBER]. Thanks.`,
    }
    case "permit_owner": return {
      goal: "Find out who picks the subs and get JP's name to them.",
      hit: ["Go easy. Many of these are fire or water damage", "Ask who is running the job", "Ask if any trades are still open", "Get the contractor's name and number"],
      steps: [
        { label: "Open", say: `Hi, is this ${first}? ${SIGN}` },
        { label: "Why you're calling", say: l.opener || `I saw the permit for ${job} on ${street}. Is any of the work still open for a price?` },
        { label: "Find who decides", say: "Who's picking the crews, you or the contractor?" },
        { label: "Close", say: "What's the best number for them? Is it okay if I say we talked?" },
      ],
      pushback: [
        { they: "Insurance is handling it.", say: "Understood. Who's the contractor they're working with? We'd bid to them." },
        { they: "It's all hired out.", say: "Good. I hope it goes smoothly. Thanks for your time." }, WHO, PAID,
      ],
      voicemail: `Hi ${first}, this is Patrick with JP Pro Services. I'm calling about the work on ${street}. If any of it is still open, JP can give a price. My number is [YOUR NUMBER]. Thanks.`,
    }
    default: return {
      goal: "Get JP a roof visit.",
      hit: ["Ask who handles the roof", "Ask how old it is", "Ask about leaks", "Ask if they have a roofer or a bid list", "Offer a look and a written price"],
      steps: [
        { label: "Open", say: `Hi, this is Patrick with JP Pro Services. Who handles the roof at ${street}?` },
        { label: "Why you're calling", say: l.opener || "From aerial photos it looks like that roof has been on there a long time. Do you know when it was last replaced?" },
        { label: "Find the need", say: "Have you had any leaks, or is a new roof in next year's budget?" },
        { label: "Close", say: "JP can take a look and give you a price for your files. Who would need to approve that visit?" },
      ],
      pushback: [
        { they: "We have a roofer.", say: "Good. Do you take more than one price when it's time to replace it?" },
        { they: "It's not leaking.", say: "That's the cheapest time to plan it. Want a price for next year's budget?" },
        { they: "You need to be on our vendor list.", say: "How do we get on it?" }, PAID,
      ],
      voicemail: `Hi, this is Patrick with JP Pro Services. I'm calling about the roof at ${street}. It looks like an older one, and we'd like to give you a price for your files. My number is [YOUR NUMBER]. Thanks.`,
    }
  }
}

/** What Patrick noticed, and is it handled. Said the way he would text a neighbor. */
function noticed(l: ScriptLead): { saw: string; ask: string } {
  if (l.plan) return l.plan
  const street = l.street || "your street", job = l.job || "your project"
  switch (l.script as ScriptKind) {
    case "builder": return { saw: "I noticed you've got work going around Nashville.", ask: "Are your subs handled, or could you use a hand?" }
    case "restoration": return { saw: "I noticed you all do rebuilds around Nashville.", ask: "Are your subs handled, or could you use another crew?" }
    case "flipper": return { saw: `I noticed you picked up the house on ${street}.`, ask: "Do you have the work handled, or still need someone?" }
    case "sub": return { saw: `I noticed you've got a job going on ${street}.`, ask: "Are your subs handled, or is anything still open?" }
    case "roof": return { saw: `I noticed the roof on your building on ${street} looks like it's been up there a while.`, ask: "Is that handled, or do you need someone to take a look?" }
    default:
      if (/city notice/i.test(job)) return { saw: `I noticed the city has an open notice on ${street}.`, ask: "Is that handled, or could you use a hand?" }
      if (/fire/i.test(job)) return { saw: `I noticed there was a fire at the house on ${street}. I hope everyone's okay.`, ask: "Is the repair work handled, or do you still need someone?" }
      return { saw: `I noticed the permit for ${job} on ${street}.${/water|storm/i.test(job) ? " I hope everyone's okay." : ""}`, ask: "Is that handled, or do you still need someone?" }
  }
}

export function textScripts(l: ScriptLead): TextScript[] {
  const hey = l.first_name ? `Hey ${l.first_name}` : "Hey", thanks = l.first_name ? `Thanks ${l.first_name}!` : "Thanks!"
  const { saw, ask } = noticed(l)
  const about = l.script === "builder" || l.script === "restoration" ? "" : ` about ${l.street || "your street"}`
  const company = ["builder", "restoration", "sub", "roof"].includes(l.script)
  return [
    { title: "First text", result: "texted", when: company ? "Only if they gave you a cell number" : "Only after the do-not-call check", body: `${hey}, it's Patrick with JP Pro Services. ${saw} ${ask}` },
    { title: "After no answer", result: "texted", when: "Right after a missed call", body: `${hey}, it's Patrick with JP Pro Services. Just tried calling you${about}. ${ask}` },
    { title: "Follow up", result: "texted", when: "Two or three days later, one time only", body: `${hey}, it's Patrick with JP Pro again. Just checking back${about}. ${about ? "Did you get it handled?" : "Still good on subs?"} If so, no worries!` },
    ...(l.plan ? [{ title: "When they write back", result: "text_reply" as const, when: "Asks what we still need to know", body: `Thanks for getting back to me! ${l.plan.find.slice(0, 2).map((f) => f.ask).join(" ")}` }] : []),
    { title: "If they still need someone", result: "text_reply", when: l.plan ? "Once you know what they need" : "When they write back", body: company
      ? "Awesome, we'd love to help. What do you need done, and is there anything you can send over so JP can price it?"
      : "Awesome, happy to help. JP can swing by and take a look. What day works best for you?" },
    { title: "After they agree to a visit", result: "text_visit", when: "Right after", body: `${thanks} JP will see you then. Just text me here if anything changes.` },
  ]
}

export function letterScript(l: ScriptLead): string | null {
  if (l.script !== "homeowner") return null
  const why = l.plan ? `I work with JP Pro Services, a local contractor. We look through public records for local jobs. ${l.plan.saw}`
    : `I saw in public records that ${l.opener ? `you have some work coming up on ${l.street || "your street"}` : `you're planning ${l.job || "a project"} on ${l.street || "your street"}`}. I work with JP Pro Services, a local contractor.`
  return `Hi ${l.first_name || "neighbor"},

${why}

If you've got it covered, good luck with the project. If you still need someone for any part of it, JP can come take a look and give you a price. The visit is free and you don't owe us anything.

Call or text me at [YOUR NUMBER].

Patrick
JP Pro Services`
}
