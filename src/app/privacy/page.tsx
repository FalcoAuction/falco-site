import Link from "next/link"
import { SitePage } from "@/app/v2/site-page"

export const metadata = {
  title: "Privacy · FALCO Tennessee",
  description:
    "How FALCO handles the information you share through our forms, calls, and emails.",
  alternates: { canonical: "/privacy" },
}

export default function PrivacyPage() {
  return (
    <SitePage>
    <div className="pg-legacy pg-old">
      {/* Background — same v2 stack, static */}

      {/* Header */}

      {/* Hero */}
      <section className="mx-auto max-w-3xl px-6 pt-20 pb-8 md:px-10 md:pt-28">
        <div className="text-[11px] uppercase tracking-[0.22em] text-[var(--mocha)]">
          Privacy
        </div>
        <h1 className="mt-4 text-[36px] md:text-[52px] leading-[1.05] tracking-[-0.02em] font-semibold">
          How we handle what you tell us.
        </h1>
        <p className="mt-6 text-[15px] md:text-[17px] leading-[1.65] text-[var(--ink-soft)]">
          Short version: we use the information you share to respond to you, and
          we don&apos;t sell it. Last updated December 1, 2026.
        </p>
      </section>

      {/* Body */}
      <section className="mx-auto max-w-3xl px-6 pb-24 md:px-10 md:pb-32">
        <div className="rounded-2xl border border-[var(--rule)] bg-[var(--paper-raised)] p-6 md:p-10 backdrop-blur-sm space-y-8 text-[14px] md:text-[15px] leading-[1.7] text-[var(--ink-soft)]">
          <Block title="What we collect">
            <p>
              When you submit a form on this site (homeowner request, buyer
              registration, partner inquiry, or general inquiry), we collect
              what you type into that form. Typically that&apos;s your name, email,
              phone, and a few details about your situation or company.
            </p>
            <p>
              When you email us at{" "}
              <span className="text-[var(--mocha)]">help@falco.llc</span>, we
              receive whatever you send.
            </p>
            <p>
              We use Google Analytics to understand how people find and use
              this site (pages viewed, approximate location, device type, and
              the search or link that brought you here). Google sets cookies
              to do this. We use it only to improve the site; we do not use it
              to build advertising profiles, and we do not sell this data. Google processes the analytics data as our service provider. You can opt out with Google&apos;s{" "}
              <a
                href="https://tools.google.com/dlpage/gaoptout"
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="text-[var(--mocha)] underline underline-offset-4"
              >
                browser add-on
              </a>{" "}
              or by blocking cookies in your browser. Our hosting provider also
              keeps standard server logs (IP address, request time, page) for
              operational and security purposes.
            </p>
          </Block>

          <Block title="Chat and service providers">
            <p>When you use the AI assistant, the messages in that conversation are sent to OpenAI to generate a response. If you provide a name and email for follow-up, FALCO may save the conversation and a summary with your inquiry. Avoid sending account numbers, Social Security numbers, privileged material or sensitive documents.</p>
            <p>We use Vercel to host the site, Supabase to store requests, Resend to send service emails, and Google Analytics for site usage. Twilio processes consented text messages. These providers process information needed to deliver their services. OpenAI&apos;s processing and retention are governed by its API data policies.</p>
            <p>We track successful form submissions by form type to understand whether the site works. Those analytics events do not include your name, email, phone number, asset details or message.</p>
          </Block>

          <Block title="What we do with it">
            <p>
              We use what you share to respond to you, prepare the analysis you
              asked for, and follow up about your situation. For homeowners,
              that means looking up public county records on the property you
              identified so we can come back with real numbers.
            </p>
            <p>
              We may share information with the licensed Tennessee auction firm
              we&apos;d partner with on your specific listing. That sharing is
              limited to what&apos;s needed to do the work.
            </p>
          </Block>

          <Block title="What we don't do">
            <p>
              We don&apos;t sell, rent, or trade your personal information to data
              brokers, lead aggregators, or marketers.
            </p>
            <p>
              A seller or general inquiry does not enroll you in marketing. Buyer registration requests auction-match emails; you can ask us to stop them at any time.
              If we ever start a newsletter, it&apos;ll be opt-in only.
            </p>
          </Block>

          <Block title="SMS / Text messaging">
            <p>
              FALCO sends text messages only with your consent. You opt in
              during a phone conversation with Patrick Armour (Tennessee
              licensed auctioneer) by verbally agreeing to receive text
              follow-up about your property, or by submitting the consent
              form on this site. We record the date and manner of your
              consent. We do not send marketing blasts, and we do not text
              anyone who has not opted in.
            </p>
            <p>
              Messages relate to your specific case: follow-up on the
              conversation you had with us, scheduling, documents you
              requested, and answers to your questions.
            </p>
            <p>
              <strong className="text-[var(--ink)]">What we collect:</strong> the
              phone number you provided, the content of your messages,
              timestamps, your consent record, and (when known) the property
              the conversation relates to.
            </p>
            <p>
              <strong className="text-[var(--ink)]">Frequency:</strong> message
              frequency varies based on the conversation. Most active cases
              involve 1–10 messages.
            </p>
            <p>
              <strong className="text-[var(--ink)]">No marketing or third-party
              sharing:</strong> No mobile information will be shared with third
              parties or affiliates for marketing or promotional purposes. All
              of the categories above exclude text-messaging originator opt-in
              data and consent; this information is not shared for marketing. Service providers such as Twilio may process it solely to deliver messages and maintain consent and opt-out records.
            </p>
            <p>
              <strong className="text-[var(--ink)]">Carrier costs:</strong> Message
              and data rates may apply. FALCO does not control your carrier&apos;s
              pricing.
            </p>
            <p>
              <strong className="text-[var(--ink)]">Opt out:</strong> Reply{" "}
              <span className="text-[var(--mocha)]">STOP</span> at any time to
              stop receiving messages. We also honor{" "}
              <span className="text-[var(--mocha)]">UNSUBSCRIBE</span>,{" "}
              <span className="text-[var(--mocha)]">CANCEL</span>,{" "}
              <span className="text-[var(--mocha)]">END</span>, and{" "}
              <span className="text-[var(--mocha)]">QUIT</span>. You can also
              email{" "}
              <span className="text-[var(--mocha)]">help@falco.llc</span> with
              the subject line &quot;Stop SMS.&quot; Opt-out records are kept
              indefinitely so we do not contact you again.
            </p>
            <p>
              <strong className="text-[var(--ink)]">Help:</strong> Reply{" "}
              <span className="text-[var(--mocha)]">HELP</span> for sender
              identification and contact information.
            </p>
          </Block>

          <Block title="How long we keep it">
            <p>
              Form submissions, saved chat inquiries and email correspondence are retained for our
              records and to maintain continuity if you reach out again. You
              can ask us to delete your information at any time by emailing{" "}
              <span className="text-[var(--mocha)]">help@falco.llc</span> with
              the subject line &quot;Delete my information.&quot; We may retain records needed for legal obligations, disputes, security and suppression of unwanted contact. We will explain any applicable retention when responding.
            </p>
          </Block>

          <Block title="Security">
            <p>
              Form data is transmitted over HTTPS and stored in a managed
              Postgres database with restricted access. No system is perfectly
              secure, but we treat what you share with reasonable care.
            </p>
          </Block>

          <Block title="Children">
            <p>
              This site is not directed at children under 13, and we don&apos;t
              knowingly collect information from them.
            </p>
          </Block>

          <Block title="Changes">
            <p>
              If we make material changes to how we handle your information,
              we&apos;ll update this page and revise the &quot;Last updated&quot; date above.
            </p>
          </Block>

          <Block title="Contact">
            <p>
              Questions about privacy go to{" "}
              <span className="text-[var(--mocha)]">help@falco.llc</span>, or use
              the{" "}
              <Link
                href="/inquiry"
                className="text-[var(--mocha)] hover:text-[var(--mocha)] underline underline-offset-4"
              >
                general inquiry form
              </Link>
              .
            </p>
          </Block>
        </div>
      </section>

      {/* Footer */}
    </div>
    </SitePage>
  )
}

function Block({
  title,
  children,
}: {
  title: string
  children: React.ReactNode
}) {
  return (
    <div>
      <h2 className="text-[11px] uppercase tracking-[0.22em] text-[var(--mocha)] mb-3">
        {title}
      </h2>
      <div className="space-y-3">{children}</div>
    </div>
  )
}
