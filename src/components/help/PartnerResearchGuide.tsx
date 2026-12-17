import React from "react";
import { MAX_HIGHLIGHTS } from "../../research/partnerHighlights";
import { AlertTriangle, ArrowDown, ArrowRight, Check, CheckCircle2, Eye, FileUp, ListChecks, Lock, Pin, Share2, Sparkles, Tag, XCircle } from "lucide-react";
import * as api from "../../api/client";
import { MAX_PINNED_FIGURES, MAX_RESEARCH_FILES, PARTNER_PROVIDERS, type PartnerProvider, type PartnerProviderId } from "../../research/partnerData";
import { STALE_AFTER_MONTHS } from "../../research/libraryHealth";
import { CHART_KIND_LABELS, MAX_CHARTS, type PartnerChart } from "../../research/partnerCharts";
import type { PartnerHighlight } from "../../research/planHighlights";
import type { PartnerProof, PlacedProof } from "../../research/partnerProof";
import { PartnerChartsPanel } from "../PartnerChartsPanel";
import { PlanHighlights } from "../PlanHighlights";
import { ProofLine } from "../ProofLine";
import { PartnerLogo } from "../PartnerLogo";
import { Example, Question, Steps, Subhead, Tip, Topic, Ui, type HelpTopic } from "./helpParts";

// How partner research works, for the people who sell and plan with it. Button and field names must
// read exactly as they do on screen; limits come from the code so the guide cannot fall behind them.

export const PARTNER_RESEARCH_TOPICS: HelpTopic[] = [
  { id: "overview", title: "How it works" },
  { id: "partners", title: "Which partner to use" },
  { id: "new-plan", title: "Use it in a new plan" },
  { id: "existing-plan", title: "Add it to a finished plan" },
  { id: "upload", title: "Upload research" },
  { id: "review", title: "Review the figures" },
  { id: "highlights", title: "See the key highlights" },
  { id: "labels", title: "Label it" },
  { id: "on-the-plan", title: "What you get on the plan" },
  { id: "findings", title: "What the research says" },
  { id: "proof", title: "Proof beside a decision" },
  { id: "conflicts", title: "When research disagrees" },
  { id: "index", title: "Explain an index" },
  { id: "client", title: "Share it with a client" },
  { id: "current", title: "Keep it current" },
  { id: "questions", title: "Common questions" },
];

const FLOW = [
  { icon: FileUp, title: "Upload", text: "Add the partner's file", topic: "upload" },
  { icon: ListChecks, title: "Review", text: "Approve the figures", topic: "review" },
  { icon: Tag, title: "Label", text: "Say who it can help", topic: "labels" },
  { icon: Sparkles, title: "Use", text: "Tick it for a plan", topic: "new-plan" },
  { icon: Share2, title: "Share", text: "The client sees the source", topic: "client" },
];

const GOOD_FOR: Array<{ id: PartnerProviderId; answers: string; ask: string }> = [
  { id: "gwi", answers: "What people think, watch and buy, and how they find brands", ask: "What does this audience care about?" },
  { id: "resonate", answers: "Values, motivations and life stage, often by market", ask: "Why would they switch, and who is about to?" },
  { id: "mediaradar", answers: "What competitors spend, by channel, market and month", ask: "Where are competitors advertising?" },
  { id: "statista", answers: "The size and growth of a market or industry", ask: "How big is the opportunity?" },
  { id: "census", answers: "Households, income, devices and internet access", ask: "Who lives in this market?" },
];

const point = (label: string, value: number, display: string, statement: string) => ({ factId: label, label, value, display, statement });
const EXAMPLE_CHARTS: PartnerChart[] = [
  {
    id: "a", kind: "index", title: "What sets movers apart", datasetId: "x", provider: "resonate", providerLabel: "Resonate", scope: "Detroit residents, compared with all online adults", period: "2026",
    points: [point("Plan to move", 190, "190", "Detroit residents planning to move indexed at 190."), point("Work from home", 135, "135", "Detroit residents who work from home indexed at 135."), point("Own their home", 80, "80", "Detroit residents who own their home indexed at 80.")],
  },
  {
    id: "b", kind: "shares", title: "What they look for in a provider", datasetId: "x", provider: "resonate", providerLabel: "Resonate", scope: "Detroit residents", period: "2026",
    points: [point("Cost", 53, "53%", "53% of Detroit residents look for cost."), point("Speed", 41, "41%", "41% of Detroit residents look for speed."), point("Reliability", 28, "28%", "28% of Detroit residents look for reliability.")],
  },
];

const EXAMPLE_PROOF: PartnerProof = {
  id: "proof", target: { section: "channels", item: "ctv", label: "CTV / OTT" },
  sentence: "Competitors in Detroit put more into ad-supported streaming than any other media type.",
  figures: [{ display: "$2,400,000", statement: "Ad-supported streaming was the largest media type in Detroit, with $2,400,000 of competitor spend.", caption: "Detroit, January to June 2026" }],
  datasetId: "x", provider: "mediaradar", credit: "MediaRadar", factIds: ["x"], shownIds: ["x"],
};
const MOVERS_PROOF: PartnerProof = {
  ...EXAMPLE_PROOF, id: "movers", sentence: "", provider: "resonate", credit: "Resonate",
  figures: [{ display: "1.9x average", note: "index 190", statement: "Detroit residents planning to move indexed at 190.", caption: "" }],
};
const placed = (proof: PartnerProof): PlacedProof[] => [{ proof, changed: null, place: { key: "channels/ctv", kind: "channel", says: "", target: proof.target } }];

const EXAMPLE_FINDING: PartnerHighlight = {
  id: "finding", headline: "Detroit residents are far more likely than average to be planning a move",
  meaning: "Supports reaching people on CTV / OTT before they choose a provider for a new home.",
  supports: { section: "channels", item: "ctv", label: "CTV / OTT" },
  statement: "Detroit residents planning to move indexed at 190.", caption: "Detroit, 2026",
  datasetId: "x", provider: "resonate", credit: "Resonate", visual: { kind: "average", index: 190 }, factIds: ["x"], shownIds: ["x"],
};
// Just enough of a plan for the finding to have something to support.
const EXAMPLE_PLAN = { channelStrategy: { mediaPlan: { channels: [{ channelId: "ctv", channelName: "CTV / OTT", allocationPercent: 35 }] } } };

export function PartnerResearchGuide({ goTo }: { goTo: (topicId: string) => void }) {
  // The logos an admin has uploaded; the names stand in until they load.
  const [providers, setProviders] = React.useState<PartnerProvider[]>(PARTNER_PROVIDERS);
  React.useEffect(() => { api.getPartnerProviders().then((r) => setProviders(r.providers)).catch(() => {}); }, []);
  const logo = (id: PartnerProviderId, size: "sm" | "md" = "sm") => <PartnerLogo provider={providers.find((p) => p.id === id) ?? PARTNER_PROVIDERS.find((p) => p.id === id)!} size={size} />;

  return (
    <>
      <Topic id="overview" title="Back a plan with research the client can trust" intro="Partner research puts real figures from GWI, Resonate, MediaRadar, Statista and the Census into your plan, with the partner's name beside each one. They show the client why the plan makes the choices it does. A person approves every figure before a plan can use it.">
        <ol className="grid gap-2 sm:grid-cols-5">
          {FLOW.map((step, i) => (
            <li key={step.title} className="relative">
              <button type="button" onClick={() => goTo(step.topic)} className="flex h-full w-full items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 text-left transition-colors hover:border-indigo-300 hover:bg-indigo-50/40 cursor-pointer sm:flex-col sm:items-start sm:gap-2">
                <step.icon className="h-5 w-5 shrink-0 text-indigo-600" aria-hidden />
                <span>
                  <span className="block text-sm font-bold text-slate-900">{i + 1}. {step.title}</span>
                  <span className="block text-xs leading-snug text-slate-500">{step.text}</span>
                </span>
              </button>
              {i < FLOW.length - 1 && <ArrowRight aria-hidden className="absolute -right-[13px] top-1/2 z-10 hidden h-4 w-4 -translate-y-1/2 rounded-full bg-white text-slate-400 sm:block" />}
            </li>
          ))}
        </ol>
        <p>Steps 1 to 3 happen once for each file. After that, anyone on the team can use the research in any plan it suits.</p>

        <Example caption="One figure, from the partner's file to your client.">
          <div className="grid items-stretch gap-2 sm:grid-cols-[1fr_auto_1fr_auto_1.2fr]">
            <Stage label="In the partner's file">
              <table className="w-full text-xs"><tbody>
                <tr className="text-slate-400"><td className="py-0.5">Detroit</td><td className="text-right">Index</td></tr>
                <tr><td className="py-0.5">Plan to move</td><td className="text-right"><span className="rounded bg-amber-200 px-1 font-bold text-slate-900">190</span></td></tr>
                <tr className="text-slate-400"><td className="py-0.5">Rent a home</td><td className="text-right">121</td></tr>
              </tbody></table>
            </Stage>
            <Arrow />
            <Stage label="In the library">
              <p className="text-xs text-slate-700">Detroit residents planning to move indexed at 190.</p>
              <span className="mt-2 inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[11px] font-bold text-emerald-700"><CheckCircle2 className="h-3 w-3" aria-hidden /> Approved</span>
            </Stage>
            <Arrow />
            <Stage label="In the plan">
              <p className="mb-2 text-xs text-slate-700">Recommendation: reach people before they move.</p>
              <ProofLine proofs={placed(MOVERS_PROOF)} isShareView />
            </Stage>
          </div>
        </Example>
      </Topic>

      <Topic id="partners" title="Which partner to use" intro="Start from the question you need to answer.">
        <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200">
          {GOOD_FOR.map((p) => (
            <li key={p.id} className="grid gap-x-4 gap-y-1 px-4 py-3 sm:grid-cols-[7rem_1fr] sm:items-center">
              <span>{logo(p.id, "md")}</span>
              <span>
                <span className="block font-semibold text-slate-900">{p.ask}</span>
                <span className="block text-xs text-slate-500">{p.answers}</span>
              </span>
            </li>
          ))}
        </ul>
        <Tip>Two partners together make a stronger case than one. For example, use MediaRadar to show where competitors spend and Resonate to show why the audience is open to switching.</Tip>
      </Topic>

      <Topic id="new-plan" title="Use it in a new plan" intro="Everything is in the Partner research box on the Brief tab, below the advertiser's name.">
        <Steps>
          <p>Enter the advertiser and check the <Ui>Vertical</Ui>. It is filled in for you, and it helps find research that fits.</p>
          <p>Tick the research you want. Approved research made for this advertiser is already ticked.</p>
          <p>Open <Ui>Preview figures</Ui> to see which figures are likely to be used. Pin any the plan must include. The final choice is made when the plan runs, and figures that do not relate to it are left out.</p>
          <p>Generate the plan. If the research covers markets the plan doesn't, you are asked about them first.</p>
          <p>The findings and the proof beside each decision arrive a few minutes after the plan opens, once its audience segments are in.</p>
        </Steps>
        <Example caption="Suggestions are never ticked for you, because the research was made for someone else.">
          <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3 text-xs">
            <Tick on><span className="mr-1 inline-flex align-middle">{logo("resonate")}</span> <b>Home internet audience</b> <span className="text-slate-500">· 64 approved figures</span></Tick>
            <p className="flex items-center gap-1 pt-1 font-semibold text-indigo-700"><Sparkles className="h-3 w-3" aria-hidden /> Suggested for this brief</p>
            <Tick><span className="mr-1 inline-flex align-middle">{logo("mediaradar")}</span> <b>Telecom competitor spend</b> <span className="text-slate-500">· 40 approved figures</span><span className="block text-[11px] text-indigo-600">Telecommunications · about home internet · covers Detroit</span></Tick>
          </div>
        </Example>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Subhead>If you are asked about markets</Subhead>
            <p className="mt-1">This happens when the plan is National, or targets none of the markets in this advertiser's research. Tick only places the client serves, then click <Ui>Target selected markets</Ui>. This changes the plan's reach and budget. To leave the plan as it is, click <Ui>Keep National</Ui>: the research is still used. You aren't asked again unless the research or the plan's markets change.</p>
          </div>
          <div>
            <Subhead>When something is suggested</Subhead>
            <p className="mt-1">The topic or market has to fit your brief. Being in the same vertical is not enough. The line under each suggestion says why it was picked.</p>
          </div>
          <div>
            <Subhead><span className="inline-flex items-center gap-1.5"><Pin className="h-3.5 w-3.5 text-indigo-600" aria-hidden /> Pin your must-haves</span></Subhead>
            <p className="mt-1">A plan has limited room, so it uses the figures closest to the brief. Pin up to {MAX_PINNED_FIGURES} to make sure they are considered. You are told if one is missed.</p>
          </div>
        </div>
      </Topic>

      <Topic id="existing-plan" title="Add it to a finished plan" intro="No need to start again. You choose each change before anything is saved.">
        <Steps>
          <p>Open the plan, scroll to the end and click <Ui>Add Partner Research</Ui>. If the plan already has some, click <Ui>Update research</Ui> in its Data Partners section.</p>
          <p>Tick the research and click <Ui>Prepare changes</Ui>. This takes two or three minutes.</p>
          <p>Go through what is offered, then click <Ui>Add to plan</Ui>.</p>
        </Steps>
        <div className="overflow-x-auto rounded-2xl border border-slate-200">
          <table className="w-full min-w-[30rem] text-left text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="px-4 py-2 font-semibold">What is offered</th><th className="px-4 py-2 font-semibold">To start with</th><th className="px-4 py-2 font-semibold">What to do</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              <OfferRow name="What the research says" ticked action="Untick any finding you don't want" />
              <OfferRow name="Proof beside the plan's decisions" ticked action="Untick any figure that doesn't back up its point" />
              <OfferRow name="Rewritten to cite the partners" ticked action={<>Open <Ui>Compare</Ui> and untick any text you don't want</>} />
              <OfferRow name="Competitive landscape" ticked action="Untick it if competitor spend doesn't help the pitch" />
              <OfferRow name="Charts for the client" action="Tick the ones worth showing" />
              <OfferRow name="Budget moves the data argues for" action="Tick only if you agree. It changes the media mix" />
            </tbody>
          </table>
        </div>
        <p><b>If the plan already has findings or proof,</b> the new ones start unticked so yours are not replaced by accident. Any you tick replace the old ones, except those you reworded, kept or hid.</p>
        <p>A version is saved first, so you can go back from <Ui>History</Ui>.</p>
      </Topic>

      <Topic id="upload" title="Upload research" intro="Open the library with the Library button in the Partner research box. If the library is empty, the button says Upload data.">
        <Steps>
          <p>Drop in the partner's files: PDF, Word, Excel, CSV or a picture of a chart. Files about the same study can go up together, {MAX_RESEARCH_FILES} at most.</p>
          <p>Fill in <Ui>Prepared for</Ui> if it was made for one advertiser. Leave it empty for general research.</p>
          <p>Click <Ui>Upload and read</Ui>. Reading takes a minute or two, then the figures are ready to review.</p>
        </Steps>
        <Tip><b>Use the partner's own export when you have it.</b> A spreadsheet can be checked number by number. A screenshot or someone's written summary can't, so its figures need more care.</Tip>
      </Topic>

      <Topic id="review" title="Review the figures" intro="This is the most important step. Approving a figure puts the partner's name on it in front of a client.">
        <Example caption="Figures that need a closer look come first, with the reason.">
          <ul className="space-y-2 text-xs">
            <li className="rounded-xl border border-slate-200 bg-white p-3">
              <p className="text-slate-800">53% of Detroit residents look for cost when choosing a provider.</p>
              <p className="mt-1 flex items-start gap-1 text-amber-800"><AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden /><span><b>Look closely.</b> This number is not in the spreadsheet.</span></p>
            </li>
            <li className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3">
              <p className="text-slate-800">41% of Detroit residents look for speed when choosing a provider.</p>
              <span className="flex gap-1.5">
                <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 font-bold text-emerald-700"><CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> Approve</span>
                <span className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 font-bold text-slate-600"><XCircle className="h-3.5 w-3.5" aria-hidden /> Reject</span>
              </span>
            </li>
          </ul>
        </Example>
        <Steps>
          <p>Start with <Ui>Look closely</Ui>. Click a figure to see it in the partner's file, then approve, correct or reject it.</p>
          <p>Skim the rest. If they look right, click <Ui>Approve all clear figures</Ui>.</p>
          <p>Click <Ui>Save review</Ui>. Nothing counts until you do.</p>
        </Steps>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Subhead>Check four things</Subhead>
            <ul className="mt-1.5 space-y-1">
              {["The number matches the file", "It says who was measured", "It says where", "It says when"].map((t) => <li key={t} className="flex items-center gap-2"><Check className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden />{t}</li>)}
            </ul>
          </div>
          <div>
            <Subhead>Go faster with the keyboard</Subhead>
            <p className="mt-1">With a figure open:</p>
            <dl className="mt-1.5 grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1.5">
              {[["A", "Approve and go to the next"], ["R", "Reject and go to the next"], ["E", "Edit"], ["↑ ↓", "Move between figures"]].map(([key, what]) => (
                <React.Fragment key={key}><dt><kbd className="inline-block min-w-7 rounded-md border border-b-2 border-slate-300 bg-white px-1.5 py-0.5 text-center font-sans text-xs font-bold text-slate-700">{key}</kbd></dt><dd>{what}</dd></React.Fragment>
              ))}
            </dl>
          </div>
        </div>
        <p>If you think a figure was missed, click <Ui>Read again</Ui>. New figures are added for review, and nothing you already decided changes.</p>
      </Topic>

      <Topic id="highlights" title="See the key highlights" intro="Open any research in the library and Key highlights is at the top: the few findings most worth knowing. Start here to see what the data says.">
        <Steps>
          <p>Click <Ui>See it in the file</Ui> to open a highlight's figure beside the partner's original.</p>
          <p>Reword, reorder or remove highlights with the buttons on each one. Star any figure in the list to add it. Research can have {MAX_HIGHLIGHTS}.</p>
          <p>Click <Ui>Save review</Ui> to keep your changes.</p>
        </Steps>
        <p>Click <Ui>Find highlights</Ui> for research that has none yet, or to look again. Ones you starred or reworded stay.</p>
        <Tip><b>“Not reviewed yet” means a figure behind it still needs approval.</b> These highlights are for your team only. Each plan gets its own findings, chosen to fit that plan, so changing one here doesn't change a plan.</Tip>
      </Topic>

      <Topic id="labels" title="Label it" intro="Labels decide which briefs research is suggested for. Until someone confirms them, it is never suggested for another advertiser.">
        <div>
          <Subhead>Who it's for</Subhead>
          <ul className="mt-2 grid gap-2 sm:grid-cols-3">
            {[
              ["This advertiser only", "Too specific to help anyone else, such as a study of their own customers", "Never suggested to others"],
              ["Same vertical", "Useful across an industry, such as fiber competitor spend", "Suggested in its verticals when the topic or market fits"],
              ["Any advertiser", "About people or places in general, such as Census households", "Suggested to any brief it fits"],
            ].map(([name, when, then]) => (
              <li key={name} className="rounded-xl border border-slate-200 p-3">
                <p className="font-bold text-slate-900">{name}</p>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">{when}</p>
                <p className="mt-2 text-xs font-semibold text-indigo-700">{then}</p>
              </li>
            ))}
          </ul>
        </div>
        <p><b>Verticals</b> are the industries it helps. <b>Tags</b> are what it is about, such as “life stage” or “gambling”. Pick tags that already exist where you can, so research on the same subject is found together.</p>
        <Tip>Many to label? Click <Ui>Suggest labels</Ui> in the library. The AI drafts them, you check each one and click <Ui>Confirm labels</Ui>.</Tip>
      </Topic>

      <Topic id="on-the-plan" title="What you get on the plan" intro="Partner research can show up in five places. Each appears only when the research has something to say, so many plans won't have all five.">
        <dl className="space-y-3">
          <Place name="In the text">Partner figures are written into the plan, with the partner named.</Place>
          <Place name="What the research says">The few findings that matter most, each with what it means for the plan. <More to="findings" goTo={goTo} /></Place>
          <Place name="Beside a decision">“Supported by” and a figure, right next to the point it backs up. <More to="proof" goTo={goTo} /></Place>
          <Place name="What the data shows">Up to {MAX_CHARTS} charts: {Object.values(CHART_KIND_LABELS).map((l) => l.toLowerCase()).join(", ")}. You can retitle, move, hide or remove a chart, but not change its numbers.</Place>
          <Place name="Where competitors are spending">Spend by competitor and media type. It needs competitor spend figures, usually from MediaRadar.</Place>
        </dl>
        <Example caption="Two charts from “What the data shows”. Hover over a bar, or use Show figures, to read the partner's figure in full.">
          <PartnerChartsPanel charts={EXAMPLE_CHARTS} providers={providers} isShareView isHidden={false} onToggleHidden={() => {}} />
        </Example>
        <p><b>Check which figures were used.</b> Under the findings, open <Ui>Partner figures in this plan</Ui> to see each one and jump to where it is cited. Clients don't see this list.</p>
        <p><b>For a deck,</b> use the download button on the Data Partners, charts or competitor section. Each becomes a slide you can save as an image or PDF. “Supported by” lines are not on those slides. A persona's is on its own slide, from the <Ui>Export persona slides</Ui> button on the personas section.</p>
      </Topic>

      <Topic id="findings" title="What the research says" intro="This is in the plan's Data Partners section. It answers the client's question: what did the data find, and why does it matter for my plan?">
        <Example caption="Try the buttons. Nothing here is saved.">
          <FindingDemo providers={providers} onGoTo={() => goTo("proof")} />
        </Example>
        <dl className="space-y-3">
          <Place name="The headline">What the research found, in plain words.</Place>
          <Place name="The figure">The partner's own number. Their sentence is under it. You can't change either one here.</Place>
          <Place name="What it means for the plan">Why it matters here. The link beside the partner's name jumps to the part of the plan it supports.</Place>
        </dl>
        <div>
          <Subhead>Make the findings yours</Subhead>
          <p className="mt-1">Use the icons on each finding to reword, move, hide or remove it. If your new wording claims more than the figure shows, you see “Check the wording”. It is a warning only, so fix it before you share.</p>
        </div>
        <div>
          <Subhead>Look again</Subhead>
          <p className="mt-1">After a big change to the plan, click <Ui>Find highlights</Ui>. It looks for new findings and new proof together, in about a minute. Ones you reworded, kept or hid stay. The rest are replaced.</p>
        </div>
        <Tip><b>Hide, don't remove, what you never want back.</b> Find highlights can suggest a removed one again. It remembers the ones you hid.</Tip>
      </Topic>

      <Topic id="proof" title="Proof beside a decision" intro="Wherever partner research helped a part of the plan, a short note says so, right next to it. The client sees the evidence where the decision is.">
        <div>
          <Subhead>The three kinds of note</Subhead>
          <dl className="mt-2 space-y-3">
            <Place name="Based on">The text or chart states the partner's own figure. Click it to read the figures. It can't be hidden, because it is the credit for a number on the page. Edit the number out and it goes too.</Place>
            <Place name="Supported by">A partner figure backs up what the plan says there.</Place>
            <Place name="Context from">The figure doesn't prove the point, but it is useful to know there. For example, which screens competitors advertise on, beside the devices your audience uses. It is gray, so nobody takes it for proof.</Place>
          </dl>
          <p className="mt-2">Context appears only where there is no stronger note, and in at most four places in a plan.</p>
        </div>
        <Example caption="Click the eye under “What you see” and watch what the client sees. Nothing here is saved.">
          <ProofDemo />
        </Example>
        <div>
          <Subhead>Where it can appear</Subhead>
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {["Introduction", "Audience analysis", "Personas", "Audience segments", "Takeaways", "Recommendations", "Markets", "Media types", "CTV publishers", "Top domains", "Devices", "Demographics", "Timing"].map((t) => <li key={t} className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700">{t}</li>)}
          </ul>
          <p className="mt-2">On a persona it is inside the card, under the summary, so open the persona to see it. Most parts of a plan will have none, and some plans have none at all. A figure is shown only when it backs up the point or is worth knowing there. Nothing tells the client that one is missing.</p>
        </div>
        <div>
          <Subhead>Read each one before you share</Subhead>
          <p className="mt-1">AI picks which figure goes where, so a person should check. Ask: would the client read both and say “yes, that supports it”? Here is the test for choosing CTV:</p>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
              <p className="flex items-center gap-1.5 text-xs font-bold text-emerald-800"><CheckCircle2 className="h-4 w-4" aria-hidden /> Keep it</p>
              <p className="mt-1">“Competitors put more into streaming than any other media type.” It is about the same medium.</p>
            </div>
            <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-4">
              <p className="flex items-center gap-1.5 text-xs font-bold text-rose-800"><XCircle className="h-4 w-4" aria-hidden /> Remove it</p>
              <p className="mt-1">“53% look for cost when choosing a provider.” It is true, but says nothing about why CTV.</p>
            </div>
          </div>
        </div>
        <p><b>Find them all.</b> In the Data Partners section, under the findings, there is a link to each part of the plan that has a note. <Ui>Hide all proof and context from clients</Ui> is there too.</p>
        <div>
          <Subhead>When the plan changes</Subhead>
          <dl className="mt-2 space-y-3">
            <Place name="You change the budget">The proof stays.</Place>
            <Place name="You edit the text or persona it backs up">Clients stop seeing the proof or context, and you are asked if it still fits. Click <Ui>Keep</Ui> to show it again, or <Ui>Remove</Ui>. The same happens on personas with proof when you click <Ui>Update summaries</Ui>.</Place>
            <Place name="You remove or hide that part">Its proof goes with it, and comes back if you bring the part back.</Place>
            <Place name="You add something new">It has no proof until you click <Ui>Find highlights</Ui>.</Place>
          </dl>
        </div>
      </Topic>

      <Topic id="conflicts" title="When research disagrees with the plan" intro="Sometimes a partner's figure differs from ours, or argues against something the plan says. You decide what to do. Clients never see that they disagreed.">
        <p>When a new plan's research has been read, about a minute after the plan appears, a window opens if there is anything to decide. Click <Ui>Later</Ui> to come back to it: the Data Partners section keeps a notice with a <Ui>Review</Ui> button.</p>
        <div>
          <Subhead>The numbers differ</Subhead>
          <p className="mt-1">A partner measured the same thing as a chart, for the same people and place, and got a clearly different answer. New plans start with the choice set in Settings, normally the partner's figure.</p>
          <dl className="mt-2 space-y-3">
            <Place name="Use the partner's figure">The chart and the text change to it. The chart's other values are adjusted so it still adds up to 100%, and are labeled as our estimates. A chart built on published figures, such as Census data, keeps them until you choose this.</Place>
            <Place name="Keep ours, show theirs as context">The chart stays. The partner's figure appears beside it as a “Context from” note.</Place>
            <Place name="Keep ours, leave theirs out">The chart stays, and the partner's figure is not shown beside it.</Place>
          </dl>
        </div>
        <div>
          <Subhead>The research argues against the plan</Subhead>
          <p className="mt-1">For example, the plan is about people ready to switch, and a figure says most are not planning to.</p>
          <dl className="mt-2 space-y-3">
            <Place name="Adjust the message">ScoutAI rewrites that text. You read it, and can edit it, before it is saved.</Place>
            <Place name="Keep it as is">Nothing changes, and clients are not shown the figure in notes or findings.</Place>
          </dl>
        </div>
        <p><b>Changed your mind?</b> Click <Ui>Change</Ui> in the Data Partners section, or go back to the earlier version in <Ui>History</Ui>.</p>
        <Tip>You can share a plan with conflicts you haven't reviewed. The share window reminds you first.</Tip>
      </Topic>

      <Topic id="index" title="Explain an index to a client" intro="An index compares a group with the average, which is always 100. It is the number most often misread.">
        <IndexScale />
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
            <p className="flex items-center gap-1.5 text-xs font-bold text-emerald-800"><CheckCircle2 className="h-4 w-4" aria-hidden /> Say</p>
            <p className="mt-1">“They are 1.9 times as likely as average to be planning a move.”</p>
          </div>
          <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-4">
            <p className="flex items-center gap-1.5 text-xs font-bold text-rose-800"><XCircle className="h-4 w-4" aria-hidden /> Don't say</p>
            <p className="mt-1">“190% of them are planning a move,” or “most of them are.” An index doesn't tell you how many people.</p>
          </div>
        </div>
      </Topic>

      <Topic id="client" title="Share it with a client" intro="Findings and proof are visible to clients unless you hide them, so take a few minutes to check them first.">
        <Steps>
          <p>Read each finding in the Data Partners section. Hide any that don't help the pitch.</p>
          <p>Use the links under the findings to read each “Supported by” line. Fix any marked “(check it)”: clients can't see those until you click <Ui>Keep</Ui>.</p>
          <p>Open <Ui>Sources</Ui> and read what each partner measured. Clients can open it too. You can edit the wording in the library for future plans. It should never name who the research was made for.</p>
          <p>Open the share link yourself to see the plan as the client will.</p>
        </Steps>
        <div>
          <Subhead>How to hide something</Subhead>
          <dl className="mt-2 space-y-3">
            <Place name="One item">Click the eye on that finding, chart, “Supported by” or “Context from” line.</Place>
            <Place name="All proof">Click <Ui>Hide all proof and context from clients</Ui> under the findings. “Based on” lines stay.</Place>
            <Place name="A whole section">Point at the section and click the eye at its top right. Hiding the Data Partners section hides the findings, but not the notes beside each part of the plan. Hide those separately.</Place>
          </dl>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Audience icon={Eye} title="The client sees" tone="text-emerald-700" items={["Partner names and logos", "What was measured, where and when", "The findings and what they mean for the plan", "“Based on”, “Supported by” and “Context from” notes", "Charts and competitor spend you leave showing"]} />
          <Audience icon={Lock} title="Only your team sees" tone="text-slate-600" items={["Anything you hid", "The partner's original files", "The lists of figures used and not used, and your pins", "Who the research was made for", "Labels, warnings and reviewer notes", "Where the research disagreed with the plan"]} />
        </div>
      </Topic>

      <Topic id="current" title="Keep it current" intro="Older research can still be used. The badges are there so you can decide, and have an answer if a client asks.">
        <ul className="space-y-2.5">
          <li className="flex flex-wrap items-center gap-x-3 gap-y-1"><Badge className="border-orange-200 bg-orange-50 text-orange-700">May be out of date</Badge> Its data is older than we like for that partner. Look for a newer export.</li>
          <li className="flex flex-wrap items-center gap-x-3 gap-y-1"><Badge className="border-slate-200 bg-slate-50 text-slate-600">Date unknown</Badge> Nobody has said when the data ends. Set <Ui>Data ends</Ui> in the library.</li>
        </ul>
        <div>
          <Subhead>When each partner's data is marked as old</Subhead>
          <FreshnessBars logo={logo} />
        </div>
        <p><b>See what is missing.</b> Click <Ui>Coverage</Ui> in the library to see what we have for each vertical. Red means we have made plans there recently without research of that kind, so it is a good place to ask a partner for more.</p>
      </Topic>

      <Topic id="questions" title="Common questions">
        <div className="space-y-2">
          <Question ask="Can I use research made for another client?">Yes, if it fits. That client is never named in your plan. Research marked “This advertiser only” is hidden from the list until you untick <Ui>Hide research made for one advertiser only</Ui>, so think twice before using it.</Question>
          <Question ask="Why can't I tick some research?">None of its figures are approved yet. Click the “to review” link beside it, approve the right ones and save.</Question>
          <Question ask="Why didn't the plan use a figure I approved?">Most likely it does not relate to this plan, or there wasn't room. Under <Ui>Data Partners</Ui> on the plan, open <Ui>Not related to this plan</Ui> to see the reasons. To use a figure anyway, pin it under <Ui>Preview figures</Ui>, then generate again or use <Ui>Update research</Ui>.</Question>
          <Question ask="Why are there only one or two findings, or none?">Only figures that say something about this plan are used. If none do, nothing is shown. Add research closer to the brief, or click <Ui>Find highlights</Ui> to look again.</Question>
          <Question ask="Why does a decision have no “Supported by” line?">No approved figure clearly backs it up, or the text already gives the figure. That is normal. To look again, click <Ui>Find highlights</Ui>. Research about the same medium, market or audience gives the best chance.</Question>
          <Question ask="Can I write my own finding or proof?">You can reword any that are there, but not add one from scratch. Pin the figure you want in <Ui>Update research</Ui> to make it more likely to be used.</Question>
          <Question ask="Why can't I see Find highlights on my plan?">The plan has no partner research, or was made before this was added. Use <Ui>Add Partner Research</Ui> at the end of the plan, or <Ui>Update research</Ui> in its Data Partners section.</Question>
          <Question ask="Why is “What it means for the plan” missing for clients?">The plan has changed since it was written. For example, the media type or persona it supports was removed. Clients still see the finding. Edit the words, or click <Ui>Find highlights</Ui>.</Question>
          <Question ask="Why does a “Supported by” line say the text changed?">The words it backs up, or the persona, were edited after it was written. Clients don't see it until you click <Ui>Keep</Ui>. If the figure no longer fits, click <Ui>Remove</Ui>.</Question>
          <Question ask="Why are there no charts?">A chart needs at least three figures that compare fairly: same source, same question, same time and same kind of people. When there aren't three, no chart is made. That is normal.</Question>
          <Question ask="Can I correct a number on a chart?">Not on the plan. Correct the figure in the library, save it, then use <Ui>Update research</Ui> on the plan.</Question>
          <Question ask="What happens to old plans if I reject a figure or remove research?">Nothing changes on plans already made. The figure just can't be used in new ones.</Question>
          <Question ask="The text changed after I added research. Can I undo it?">Yes. Open <Ui>History</Ui> on the plan and restore the version from before.</Question>
          <Question ask="Who can do all this?">Anyone signed in can upload, review, label and use research. Admins and editors also manage the list of verticals, the partner logos, what happens when figures disagree, and whether the markets question is asked, in Settings.</Question>
        </div>
      </Topic>
    </>
  );
}

/** A finding with the buttons a planner has, kept only while Help is open. */
function FindingDemo({ providers, onGoTo }: { providers: PartnerProvider[]; onGoTo: () => void }) {
  const [highlights, setHighlights] = React.useState([EXAMPLE_FINDING]);
  if (highlights.length === 0) return <PutBack onClick={() => setHighlights([EXAMPLE_FINDING])} />;
  // Escape while rewording cancels the edit, and would otherwise close Help as well.
  const keepHelpOpen = (e: React.KeyboardEvent) => { if (e.key === "Escape" && /^(?:INPUT|TEXTAREA)$/.test((e.target as HTMLElement).tagName)) e.stopPropagation(); };
  return (
    <div onKeyDown={keepHelpOpen}>
      <PlanHighlights profile={{ ...EXAMPLE_PLAN, partnerEvidence: { highlights } }} isShareView={false} providers={providers} onGoTo={onGoTo} onChange={setHighlights} />
    </div>
  );
}

/** The same proof as a planner and a client see it, so hiding it on one side shows on the other. */
function ProofDemo() {
  const [proof, setProof] = React.useState<PartnerProof | null>(EXAMPLE_PROOF);
  const row = <p className="mb-2 flex justify-between text-sm font-bold text-slate-900"><span>CTV / OTT</span><span className="tabular-nums">35%</span></p>;
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <Stage label="What you see">
        {row}
        {proof ? <ProofLine proofs={placed(proof)} isShareView={false} onChange={(_id, next) => setProof(next && { ...proof, ...next })} /> : <PutBack onClick={() => setProof(EXAMPLE_PROOF)} />}
      </Stage>
      <Stage label="What the client sees">
        {row}
        {proof && !proof.hidden ? <ProofLine proofs={placed(proof)} isShareView /> : <p className="text-xs text-slate-500">No proof shown</p>}
      </Stage>
    </div>
  );
}

function PutBack({ onClick }: { onClick: () => void }) {
  return <p className="text-xs text-slate-500">Removed. <button type="button" onClick={onClick} className="font-semibold text-indigo-700 hover:underline cursor-pointer">Put the example back</button></p>;
}

function More({ to, goTo }: { to: string; goTo: (topicId: string) => void }) {
  return <button type="button" onClick={() => goTo(to)} className="font-semibold text-indigo-700 hover:underline cursor-pointer">See an example</button>;
}

function Stage({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="rounded-xl border border-slate-200 bg-white p-3"><p className="mb-1.5 text-[11px] font-semibold text-slate-500">{label}</p>{children}</div>;
}

function Arrow() {
  return <span aria-hidden className="flex items-center justify-center text-slate-400"><ArrowRight className="hidden h-4 w-4 sm:block" /><ArrowDown className="h-4 w-4 sm:hidden" /></span>;
}

function Tick({ on, children }: { on?: boolean; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2 text-slate-700">
      <span role="img" aria-label={on ? "Ticked" : "Not ticked"} className={`mt-0.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[3px] border ${on ? "border-indigo-600 bg-indigo-600 text-white" : "border-slate-400 bg-white"}`}>{on && <Check className="h-3 w-3" strokeWidth={3} aria-hidden />}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function OfferRow({ name, ticked, action }: { name: string; ticked?: boolean; action: React.ReactNode }) {
  return (
    <tr>
      <th className="px-4 py-2.5 font-semibold text-slate-900">{name}</th>
      <td className="px-4 py-2.5"><Tick on={ticked}>{ticked ? "Ticked" : "Not ticked"}</Tick></td>
      <td className="px-4 py-2.5 text-slate-600">{action}</td>
    </tr>
  );
}

function Place({ name, children }: { name: string; children: React.ReactNode }) {
  return <div className="grid gap-x-4 gap-y-0.5 sm:grid-cols-[12rem_1fr]"><dt className="font-bold text-slate-900">{name}</dt><dd>{children}</dd></div>;
}

function Badge({ className, children }: { className: string; children: React.ReactNode }) {
  return <span className={`inline-block shrink-0 rounded border px-1.5 py-0.5 text-[11px] font-semibold ${className}`}>{children}</span>;
}

function Audience({ icon: Icon, title, tone, items }: { icon: typeof Eye; title: string; tone: string; items: string[] }) {
  return (
    <div className="rounded-2xl border border-slate-200 p-4">
      <p className={`flex items-center gap-2 font-bold ${tone}`}><Icon className="h-4 w-4" aria-hidden /> {title}</p>
      <ul className="mt-2 space-y-1.5">{items.map((t) => <li key={t} className="border-t border-slate-100 pt-1.5 first:border-0 first:pt-0">{t}</li>)}</ul>
    </div>
  );
}

/** Where 80, 100 and 190 sit on one scale from 0 to 200. */
function IndexScale() {
  const marks = [
    { value: 80, means: "20% less likely", color: "bg-amber-600" },
    { value: 100, means: "Average", color: "bg-slate-500" },
    { value: 190, means: "1.9x as likely", color: "bg-indigo-500" },
  ];
  return (
    <div role="img" aria-label={`An index scale. ${marks.map((m) => `${m.value}: ${m.means}`).join(". ")}.`} className="rounded-2xl border border-slate-200 px-5 pb-4 pt-5">
      <div className="space-y-3">
        {marks.map((m) => (
          <div key={m.value} className="grid grid-cols-[3rem_1fr] items-center gap-3 sm:grid-cols-[3rem_1fr_8rem]">
            <span className="text-right text-lg font-bold tabular-nums text-slate-900">{m.value}</span>
            <span className="relative h-3">
              <span className="absolute inset-y-[5px] inset-x-0 rounded-full bg-slate-100" />
              {m.value !== 100 && <span className={`absolute inset-y-0 ${m.color} ${m.value < 100 ? "rounded-l" : "rounded-r"}`} style={{ left: `${Math.min(m.value, 100) / 2}%`, width: `${Math.abs(m.value - 100) / 2}%` }} />}
              <span className="absolute -inset-y-2 left-1/2 w-0.5 -translate-x-1/2 bg-slate-500" />
            </span>
            <span className="col-start-2 text-xs font-semibold text-slate-600 sm:col-start-3">{m.means}</span>
          </div>
        ))}
      </div>
      <p className="mt-4 text-xs text-slate-500">The upright line is the average. Above 100 is more likely than average, below 100 is less likely.</p>
    </div>
  );
}

/** The age at which each partner's data is flagged, read from the rule itself. */
function FreshnessBars({ logo }: { logo: (id: PartnerProviderId) => React.ReactNode }) {
  const rows = GOOD_FOR.map((p) => ({ id: p.id, months: STALE_AFTER_MONTHS[p.id] })).sort((a, b) => a.months - b.months);
  const longest = Math.max(...rows.map((r) => r.months));
  return (
    <ul className="mt-2 space-y-2">
      {rows.map((r) => (
        <li key={r.id} className="grid grid-cols-[8rem_1fr_auto] items-center gap-3 text-xs">
          <span>{logo(r.id)}</span>
          <span className="h-3"><span className="block h-full rounded-r bg-indigo-500" style={{ width: `${(r.months / longest) * 100}%` }} /></span>
          <span className="w-20 text-right font-semibold tabular-nums text-slate-700">{r.months} months</span>
        </li>
      ))}
    </ul>
  );
}
