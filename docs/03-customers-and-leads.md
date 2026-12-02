# 03 · Customers and leads

**Status:** built · **Commit:** Phase 3 · **Users:** executives (their own customers), managers and admins (everyone).

## 1. How it works in practice

| Moment | Reality in an Indian real-estate office |
|---|---|
| Enquiry arrives | Portal (99acres, MagicBricks, Housing), website form, Facebook or Google ad, WhatsApp, a walk-in, a phone call, a referral, a channel partner. Often the same person comes through two channels, or months apart. |
| Who handles it | A manager assigns it, or it goes round-robin. Executives guard "their" customers; disputes come from duplicate entries. |
| First call | Within hours, or the lead goes cold. Half aren't reachable the first time. |
| Qualifying | Budget, location, type, when, and how they'll pay (own funds or loan, loan approved?). Captured in a WhatsApp chat or a notebook, rarely typed into a system. |
| Over weeks | Calls, WhatsApps, shared properties, site visits, family visits, negotiations. The record of *what was said* is what the next conversation needs. |

## 2. Decisions

| Question | Decision | Why |
|---|---|---|
| "Customer" vs "lead": two records? | **One record per person**, identified by mobile number, with a list of enquiries | Two records split the history; one record per person is what salespeople actually think in |
| Same phone comes in again | Detected **while typing** the number; becomes a new enquiry on the existing record. A lost customer is reopened as New. They stay with their owner unless that person has left. | Kills duplicate entries and ownership disputes |
| Who sees what | Executives see only their own customers (others look like they don't exist, including to the assistant). Managers and admins see all. | Matches how commissions and ownership work |
| Assignment | Manual by a manager, "whoever has the fewest open leads" when adding, or **Assign unassigned evenly** in one click. Reassigning moves planned follow-ups too. | Simple and fair; no rules engine to configure |
| Requirement capture | Type it the way they said it ("2-3 BHK near Porur, 70-80 L, home loan, by March"); it becomes structured fields you can correct | Nobody fills ten dropdowns during a call |
| Qualified means | Budget **and** location **and** type are known | Without these, matching (Phase 6) can't work, so it is the honest definition |
| Hot / warm / cold | Set by the salesperson in one click; "Not interested" on a call makes it cold | A judgement call, not a formula |

## 3. Journeys

- **Executive: phone rings.**
  1. **New lead** opens the 3-step *Add lead* sheet. Paste the WhatsApp message, call notes or portal enquiry and press **Fill the form**: the name, number, e-mail, source and requirement are filled in and marked *AI*.
  2. Check each step (Who · What they want · Budget and readiness), or fill them by hand. **Save lead** works from any step once the name, number and source are in.
  3. If the number is already a customer, the app says so and Save becomes **Add as a new enquiry**.
- **Executive: after a call.** On the customer page, **Log a call**: pick the outcome chip, note what was said, save.
  - The stage moves itself (New → Contacted after a real conversation; → Qualified once budget, location and type are known).
  - The history shows each step, including "via assistant" when the AI did it.
- **Manager: morning.**
  1. Leads shows "Assign 4 unassigned evenly".
  2. Use the *Needs attention* filter.
  3. Open any customer and change the owner from the header.
- **Anyone: before a call.** The assistant's *Summarise*, *What next?* and *Draft a follow-up* use the customer's actual history.

## 4. Screens

- **Leads** (`pages/Leads.tsx`), with a *List / Pipeline* switch beside **New lead**:
  - **Tiles:** Active leads (of the total, with an active / booked / lost bar), Overdue, Due today, Hot (score 80+), New this week. Clicking a tile filters the list.
  - **Tabs:** Active, Hot leads, Investors, HNI, Closed / Lost. Open leads are grouped by when the follow-up is due.
  - **Rows:** score ring, name, what and where, budget and buyer type, next step. Call, WhatsApp and Done appear on hover (or keyboard focus) only.
  - **Table or Classic** from 1024 px (switch in the list toolbar; Classic is the earlier list with the preview panel beside it). **Table:** Client (temperature dot, name, what and where), Stage, Budget, Executive, In stage (red "Stuck" when too long), Next follow-up and Score. Budget, In stage, Next follow-up and Score sort on click (a third click goes back to the due-date groups). Hovering a row swaps the score for *Move to…*, a menu of the stages; each move checks what that stage needs, as on the Pipeline. Phones keep the cards.
  - **Preview** in a side sheet when a row is clicked: score ring and band; timeline, buyer type and stage in one row; *Looking for* with the agent on the money row ("up to ₹40 L · Investment · Priya Sundar"); next step; the best match with an "N properties ⌄" toggle for the top 3; last contact; and actions.
- **Add lead** (`components/LeadForm.tsx`, shared by the sheet in `components/NewLead.tsx` and the page `pages/LeadNew.tsx` at `/leads/new`):
  - a step bar with 3 steps: **Who** (paste box, name, mobile, e-mail, owner, source chips), **What they want** (buy / rent / lease, type, BHK, city, localities; *More details*: area, buying for, facing, must-haves), **Budget and readiness** (budget in lakhs, timeline, payment, the starting lead score, a first note);
  - **Back / Next**, and **Save lead** from any step; errors show under each field and the step bar turns red where they are;
  - fields the AI filled carry a violet *AI* mark until edited; only empty fields are filled;
  - **Open as page** moves to `/leads/new` and keeps what was typed and the step; closing the sheet with something typed asks first; on a phone the sheet is full screen;
  - the pasted text is saved as the first enquiry message. The API is `POST /api/leads/parse-enquiry` (Gemini, or rules when there is no key).
- **Lead page** (`pages/LeadDetail.tsx`), two columns:
  - left: the stage bar (pipeline), the next step (activities), then tabs: **Activity** (history with the composer), **Matches** (from matching) and **Qualification**;
  - right, a profile card: "Agent: name" (a select for managers), phone, three dials (Property fit, Ready to buy, HNI), *Looking for*, money, then sections added by modules (site visits, deals).
  - Most of these parts come from slots (see `slots-leads.ts`), not from the page itself.

### Lead score and buyer type

Rules, not AI, in `packages/shared/src/leadScore.ts`; the API adds `score` and `segment` to every lead (`serialiseLead`).

| Part | Points | How |
|---|---|---|
| Requirement | 30 | 10 each for budget, location and type |
| Timeline | 20 | ready to buy 20, 3 months 14, 6 months 8, exploring 2 (unknown 5) |
| Payment | 15 | own funds or loan approved 15, loan 8, unknown 3 |
| Stage | 25 | new 0, contacted 6, qualified 12, visit 18, negotiation 22, booked 25 |
| Interest | 10 | hot 10, warm 5, cold 0 |

Less 5 for an overdue follow-up and 5 for a stuck stage; lost leads score 0. **Hot** means 80 or more (`HOT_SCORE`). Bands: high-priority (80+), qualified (60+), needs nurturing (40+), early stage, and closed (booked or lost).

**Buyer type** (`buyerSegment`): *Potential HNI* (budget ₹2 Cr or more), *Investor* (buying for investment), *Qualified buyer*, *General lead*.

The weights are waiting for the client's confirmation (see `STATUS.md`).

## 5. AI

| Tool | Kind | Notes |
|---|---|---|
| `search_leads` | read | Role-scoped; filters for stuck, no follow-up, overdue, temperature, owner |
| `get_lead` | read | Requirement with gaps, and the last 20 timeline items: the basis for summaries and drafts |
| `create_lead` | write | Refuses duplicates and returns the existing customer instead |
| `add_enquiry_to_existing_lead`, `update_lead_requirement`, `set_lead_temperature`, `add_lead_note`, `log_interaction` | write | Marked "via assistant" in history |
| `assign_lead` | **confirm** | Changes ownership, so a person confirms |

Offline mode handles "summarise this customer", "unassigned / hot / new / stuck leads", and reading requirements with rules.

## 6. Open questions

1. **Portal and website enquiries arriving automatically.**
   - Needs each source's webhook or email-parsing format.
   - The `addEnquiry` path is ready for it.
   - Perfox conversations could arrive the same way.
2. **Should a returning customer go back to their old owner** after, say, 6 months of no contact, or to the queue? Currently they stay with the old owner if that person is active.
