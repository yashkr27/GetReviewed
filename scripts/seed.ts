import path from "node:path";
import dotenv from "dotenv";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getCurrentKolkataMonth, shiftMonth, toMonthStartDate } from "../src/lib/time";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });
dotenv.config({ path: path.resolve(process.cwd(), ".env") });

interface SeedAccount {
  id: string;
  displayName: string;
  email: string;
  role: "manager" | "employee";
}

interface SeedReviewSpec {
  employeeId: string;
  offsetMonths: number; // 0 = currentMonth, -1 = last month, etc.
  outputQuality: number;
  attendance: number;
  teamwork: number;
  feedback: string;
}

const MANAGER_ID = "00000000-0000-4000-8000-000000000001";

const MANAGER: SeedAccount = {
  id: MANAGER_ID,
  displayName: "Ananya Verma",
  email: "manager@crystalpeople.demo",
  role: "manager",
};

const EMPLOYEES: SeedAccount[] = [
  // 0..7: 8 Pending in current cycle (m0)
  { id: "00000000-0000-4000-8000-000000000002", displayName: "Priya Nair", email: "priya.nair@crystalpeople.demo", role: "employee" },
  { id: "00000000-0000-4000-8000-000000000003", displayName: "Rohan Das", email: "rohan.das@crystalpeople.demo", role: "employee" },
  { id: "00000000-0000-4000-8000-000000000004", displayName: "Meera Iyer", email: "meera.iyer@crystalpeople.demo", role: "employee" },
  { id: "00000000-0000-4000-8000-000000000005", displayName: "Arjun Patel", email: "arjun.patel@crystalpeople.demo", role: "employee" },
  { id: "00000000-0000-4000-8000-000000000006", displayName: "Dev Roy", email: "dev.roy@crystalpeople.demo", role: "employee" },
  { id: "00000000-0000-4000-8000-000000000007", displayName: "Ishita Shah", email: "ishita.shah@crystalpeople.demo", role: "employee" },
  { id: "00000000-0000-4000-8000-000000000008", displayName: "Karan Jain", email: "karan.jain@crystalpeople.demo", role: "employee" },
  { id: "00000000-0000-4000-8000-000000000009", displayName: "Leena Paul", email: "leena.paul@crystalpeople.demo", role: "employee" },
  // 8..19: 12 Submitted in current cycle (m0)
  { id: "00000000-0000-4000-8000-000000000010", displayName: "Aarav Mehta", email: "aarav.mehta@crystalpeople.demo", role: "employee" },
  { id: "00000000-0000-4000-8000-000000000011", displayName: "Aditi Rao", email: "aditi.rao@crystalpeople.demo", role: "employee" },
  { id: "00000000-0000-4000-8000-000000000012", displayName: "Diya Sharma", email: "diya.sharma@crystalpeople.demo", role: "employee" },
  { id: "00000000-0000-4000-8000-000000000013", displayName: "Kabir Singh", email: "kabir.singh@crystalpeople.demo", role: "employee" },
  { id: "00000000-0000-4000-8000-000000000014", displayName: "Maya Sen", email: "maya.sen@crystalpeople.demo", role: "employee" },
  { id: "00000000-0000-4000-8000-000000000015", displayName: "Neel Bose", email: "neel.bose@crystalpeople.demo", role: "employee" },
  { id: "00000000-0000-4000-8000-000000000016", displayName: "Nisha Kumar", email: "nisha.kumar@crystalpeople.demo", role: "employee" },
  { id: "00000000-0000-4000-8000-000000000017", displayName: "Riya Saha", email: "riya.saha@crystalpeople.demo", role: "employee" },
  { id: "00000000-0000-4000-8000-000000000018", displayName: "Sana Ali", email: "sana.ali@crystalpeople.demo", role: "employee" },
  { id: "00000000-0000-4000-8000-000000000019", displayName: "Tara Ghosh", email: "tara.ghosh@crystalpeople.demo", role: "employee" },
  { id: "00000000-0000-4000-8000-000000000020", displayName: "Veer Gupta", email: "veer.gupta@crystalpeople.demo", role: "employee" },
  { id: "00000000-0000-4000-8000-000000000021", displayName: "Zoya Khan", email: "zoya.khan@crystalpeople.demo", role: "employee" },
];

/**
 * Realistic monthly completion cadence (Rohan Das at index 1 stays 0-history new hire):
 * - m-6 (Jun): 16/20 submitted (missed: Rohan, Dev, Karan, Tara)
 * - m-5 (Jul): 17/20 submitted (missed: Rohan, Arjun, Leena)
 * - m-4 (Aug): 19/20 submitted (all 19 established employees reviewed)
 * - m-3 (Sep): 15/20 submitted (missed: Rohan, Dev, Karan, Neel, Veer)
 * - m-2 (Oct): 17/20 submitted (missed: Rohan, Priya, Meera — shows clear Oct drop to 0 on Priya's graph)
 * - m-1 (Nov): 19/20 submitted (all 19 established employees reviewed)
 * - m0  (Dec): 12/20 submitted, 8 pending (active review queue)
 */
const MISSED_BY_OFFSET: Record<number, Set<number>> = {
  [-6]: new Set([1, 4, 6, 17]),
  [-5]: new Set([1, 3, 7]),
  [-4]: new Set([1]),
  [-3]: new Set([1, 4, 6, 13, 18]),
  [-2]: new Set([1, 0, 2]),
  [-1]: new Set([1]),
  [0]: new Set([0, 1, 2, 3, 4, 5, 6, 7]),
};

const EMPLOYEE_BASELINES: Record<
  number,
  {
    q: number[];
    a: number[];
    t: number[];
    notes: Record<number, string>;
  }
> = {
  // 0: Priya Nair (Jul ✓, Aug ✓, Sep ✓, Oct missed, Nov ✓, Dec pending)
  0: {
    q: [3, 3, 4, 3, 4, 4, 4],
    a: [4, 4, 4, 4, 4, 4, 4],
    t: [2, 3, 3, 2, 3, 3, 4],
    notes: {
      [-6]: "Solid onboarding month on regional cold-chain tracking; keep summarizing handoff items at close of day.",
      [-5]: "Completed the July inventory reconciliation with zero miscounts. Share blockers earlier in standup.",
      [-4]: "Strong August turnaround on exception sheets and consistent attendance across peak dispatch days.",
      [-3]: "First draft captured key decisions. Add a short recap after handoffs so teammates know what changed.",
      [-1]: "Share handoff notes before the weekly rollout so teammates can review dependencies earlier.",
    },
  },
  // 1: Rohan Das — intentionally 0 reviews across all months (new hire empty state)
  1: { q: [], a: [], t: [], notes: {} },
  // 2: Meera Iyer
  2: {
    q: [4, 4, 4, 4, 4, 4, 4],
    a: [4, 5, 5, 4, 4, 5, 5],
    t: [4, 4, 4, 4, 4, 4, 4],
    notes: {
      [-6]: "Accurate weekly dispatch audits and steady support for warehouse coordinators.",
      [-5]: "Reliable schedule coverage during monsoon routing adjustments; clear client updates.",
      [-4]: "Verified every edge case on monthly billing exports ahead of sign-off.",
      [-3]: "Strong onboarding support for new operations analysts. Keep documenting runbook updates.",
      [-1]: "Consistently verified edge cases on client exports and stayed ahead of sprint milestones.",
    },
  },
  // 3: Arjun Patel
  3: {
    q: [3, 3, 3, 4, 3, 3, 4],
    a: [4, 4, 4, 4, 4, 4, 4],
    t: [3, 3, 3, 3, 3, 3, 3],
    notes: {
      [-6]: "Met expectations on daily reconciliation queues; double-check invoice notes before escalation.",
      [-4]: "Improved accuracy on cold-storage logs and stayed dependable throughout shift transitions.",
      [-3]: "Caught three duplicate vendor entries before month-end close. Keep sharing QA checklists.",
      [-2]: "Handled routine ticket load reliably; flag cross-team dependencies a day sooner.",
      [-1]: "Completed reconciliation tasks accurately; raise blockers a day earlier during standup.",
    },
  },
  // 4: Dev Roy
  4: {
    q: [3, 3, 3, 3, 3, 3, 3],
    a: [3, 4, 3, 3, 3, 4, 3],
    t: [4, 4, 4, 4, 4, 4, 4],
    notes: {
      [-5]: "Always willing to pair with teammates during peak volume; keep summary totals verified.",
      [-4]: "Helpful cross-pod collaboration on route templates; watch minor formatting slips in exports.",
      [-2]: "Helpful pairing across pods. Double-check summary totals before sending client drafts.",
      [-1]: "Stepped in smoothly to cover evening handoffs and improved report consistency.",
    },
  },
  // 5: Ishita Shah
  5: {
    q: [4, 4, 5, 4, 4, 5, 5],
    a: [5, 5, 5, 5, 5, 5, 5],
    t: [4, 4, 4, 4, 4, 4, 4],
    notes: {
      [-6]: "High precision across billing reconciliations and punctual daily standup updates.",
      [-5]: "Zero errors on July compliance packs; keep mentoring junior reviewers on validation checks.",
      [-4]: "Delivered the August audit tracker early with clear variance notes for finance.",
      [-3]: "Consistent execution and calm handling of urgent client data corrections.",
      [-2]: "Reliable delivery under tight deadlines. Continue mentoring newer teammates on QA checks.",
      [-1]: "Zero defects across monthly billing audits and clear async updates throughout the week.",
    },
  },
  // 6: Karan Jain
  6: {
    q: [3, 3, 3, 3, 3, 3, 3],
    a: [4, 4, 4, 4, 4, 4, 4],
    t: [3, 3, 4, 3, 3, 3, 3],
    notes: {
      [-5]: "Consistent schedule adherence on support escalations; include brief resolution summaries.",
      [-4]: "Good coordination with regional dispatch leads during August volume spikes.",
      [-2]: "Resolved escalation backlog cleanly; keep tagging root causes on recurring issues.",
      [-1]: "Steady progress on support escalations. Add concise root-cause notes when closing tickets.",
    },
  },
  // 7: Leena Paul
  7: {
    q: [3, 3, 3, 4, 4, 4, 4],
    a: [4, 4, 4, 4, 4, 4, 4],
    t: [4, 4, 4, 4, 5, 5, 5],
    notes: {
      [-6]: "Good initial ramp-up on shift handoff templates and clear communication across hubs.",
      [-4]: "Good ramp-up on reporting templates. Keep validating source timestamps before export.",
      [-3]: "Coordinated smoothly with regional leads when carrier timetables shifted mid-week.",
      [-2]: "Facilitated smooth cross-team handoffs and stepped in proactively when schedules shifted.",
      [-1]: "Maintained strong cross-team communication and verified every weekly handoff packet.",
    },
  },
  // 8: Aarav Mehta (Submitted in current cycle, full 7-month history)
  8: {
    q: [3, 3, 3, 4, 4, 4, 5],
    a: [3, 4, 4, 4, 4, 5, 5],
    t: [3, 3, 3, 3, 4, 4, 4],
    notes: {
      [-6]: "Good initial month learning the monthly review cadence and team conventions.",
      [-5]: "Built a clean baseline tracker; add brief summaries for non-technical reviewers.",
      [-4]: "Solid execution on weekly deliverables with reliable attendance across core hours.",
      [-3]: "Strong analytical rigor; invite operations earlier when schema assumptions change.",
      [-2]: "Clean handoffs and timely status updates. Keep sharing checklist templates with the pod.",
      [-1]: "Maintained high accuracy across all data pipelines and helped unblock two teammate reviews.",
      [0]: "Delivered the Q4 audit package early with complete documentation and clear stakeholder notes.",
    },
  },
  // 9: Aditi Rao (Submitted in current cycle)
  9: {
    q: [3, 3, 4, 3, 4, 4, 5],
    a: [4, 3, 4, 4, 4, 4, 4],
    t: [3, 3, 3, 3, 3, 4, 4],
    notes: {
      [-6]: "Accurate baseline documentation during June sprint handoffs.",
      [-5]: "Consistent execution during onboarding; ask questions early when requirements are ambiguous.",
      [-4]: "Cleaned up recurring exception alerts and kept August release schedules on track.",
      [-3]: "The roster audit was accurate. Send the exception list to operations before the weekly sync.",
      [-2]: "Resolved four reporting discrepancies before sign-off. Include a short decision log for faster handoffs.",
      [-1]: "Your rollout checklist made the handoff easier to follow. Keep including an owner and due date on each action.",
      [0]: "Your release checklist caught two missing approvals before handoff. Next cycle, add an owner and due date to every open approval.",
    },
  },
  // 10: Diya Sharma
  10: {
    q: [3, 3, 4, 4, 3, 3, 4],
    a: [4, 4, 4, 4, 4, 4, 4],
    t: [3, 4, 4, 3, 3, 3, 4],
    notes: {
      [-6]: "Reliable weekly reports and helpful check-ins with regional operations.",
      [-5]: "Kept July shipment trackers accurate and shared concise Friday summaries.",
      [-4]: "Strong follow-through on open client tickets and dependable shift attendance.",
      [-3]: "Delivered clean monthly summaries; keep flagging blocked approvals mid-week.",
      [-2]: "Solid execution across routine runs; share draft figures earlier for peer check.",
      [-1]: "Accurate deliverables overall. Keep flagging external dependencies mid-week.",
      [0]: "Prepared the weekly handoff notes cleanly and followed up on all open questions before Friday.",
    },
  },
  // 11: Kabir Singh
  11: {
    q: [4, 4, 4, 4, 4, 4, 4],
    a: [4, 5, 5, 4, 5, 4, 5],
    t: [3, 4, 4, 4, 4, 4, 4],
    notes: {
      [-6]: "Dependable start on weekly QA reviews and steady schedule adherence.",
      [-5]: "Punctual for all client calls and thorough in validating route updates.",
      [-4]: "Balanced August sprint volume well and documented two recurring fixes.",
      [-3]: "Caught an invoice mismatch before dispatch sign-off; strong attention to detail.",
      [-2]: "Consistent delivery and helpful peer reviews on operations scripts.",
      [-1]: "Balanced sprint workload well and shared clear documentation for recurring tasks.",
      [0]: "Always punctual for client syncs and thorough in reviewing peer pull requests.",
    },
  },
  // 12: Maya Sen
  12: {
    q: [3, 4, 4, 4, 4, 4, 4],
    a: [4, 4, 4, 4, 4, 4, 4],
    t: [4, 5, 5, 4, 5, 5, 5],
    notes: {
      [-6]: "Warm collaboration across ops and finance teams during quarter close.",
      [-5]: "Proactive July status updates helped prevent two carrier scheduling conflicts.",
      [-4]: "Strong ownership of shared runbooks and consistently clear stakeholder emails.",
      [-3]: "Maintained solid output quality while helping onboard two teammates.",
      [-2]: "Kept cross-functional threads organized during the October rollout.",
      [-1]: "Reliable communication and thoughtful support across shared deliverables.",
      [0]: "Great cross-functional communication and proactive support during the migration window.",
    },
  },
  // 13: Neel Bose
  13: {
    q: [3, 3, 3, 3, 3, 3, 3],
    a: [4, 4, 4, 4, 4, 4, 4],
    t: [3, 3, 3, 3, 3, 3, 3],
    notes: {
      [-6]: "Steady delivery on assigned tickets and consistent adherence to core hours.",
      [-5]: "Met July SLA targets; add verification notes before marking tasks complete.",
      [-4]: "Completed August audit checks on schedule with clear handoff links.",
      [-2]: "Reliable execution across routine queues; surface edge cases earlier in review.",
      [-1]: "Kept core deliverables on time; add concise test evidence in closeout notes.",
      [0]: "Met expectations on core tickets; focus on adding verification steps to closeout notes.",
    },
  },
  // 14: Nisha Kumar
  14: {
    q: [4, 4, 4, 4, 4, 4, 4],
    a: [4, 4, 4, 4, 4, 4, 4],
    t: [4, 4, 4, 4, 4, 4, 4],
    notes: {
      [-6]: "Accurate reporting packages and constructive contributions in team reviews.",
      [-5]: "Kept July temperature-compliance sheets error-free and easy to scan.",
      [-4]: "Dependable execution across weekly metrics and helpful peer review notes.",
      [-3]: "Delivered all September monthly packets ahead of the Friday deadline.",
      [-2]: "High consistency across client exports and steady collaboration with analysts.",
      [-1]: "Maintained strong accuracy on weekly summaries and mentored peers cleanly.",
      [0]: "Consistent accuracy across weekly reports and helpful feedback in design critiques.",
    },
  },
  // 15: Riya Saha
  15: {
    q: [4, 4, 4, 5, 4, 5, 5],
    a: [4, 4, 4, 4, 4, 4, 4],
    t: [4, 4, 4, 4, 4, 4, 4],
    notes: {
      [-6]: "Clean analysis on recurring exception reports and reliable attendance.",
      [-5]: "Streamlined July spreadsheet checks, reducing manual rework for the pod.",
      [-4]: "Strong accuracy on August audits and clear walkthrough notes for peers.",
      [-3]: "Identified root cause of a recurring CSV mismatch and documented the fix.",
      [-2]: "Dependable quality across all October deliverables and prompt follow-ups.",
      [-1]: "Shared reusable validation templates that helped the whole team close faster.",
      [0]: "Automated two repetitive data checks, saving the team significant review time each Friday.",
    },
  },
  // 16: Sana Ali
  16: {
    q: [4, 4, 4, 4, 4, 4, 4],
    a: [5, 5, 5, 5, 5, 5, 5],
    t: [4, 4, 4, 4, 4, 4, 4],
    notes: {
      [-6]: "Exemplary attendance and clear daily handoff logs across June shifts.",
      [-5]: "Always on schedule for morning dispatch checks and accurate status summaries.",
      [-4]: "Consistent quality on August reports and collaborative tone in shared reviews.",
      [-3]: "Reliable presence throughout quarter-end close and clean release sign-offs.",
      [-2]: "Maintained high accuracy on October exports and supported peer handoffs smoothly.",
      [-1]: "Dependable schedule adherence and constructive edits on team release notes.",
      [0]: "Reliable schedule adherence and thoughtful collaboration on shared release notes.",
    },
  },
  // 17: Tara Ghosh
  17: {
    q: [3, 3, 3, 3, 3, 3, 3],
    a: [3, 3, 4, 3, 3, 3, 3],
    t: [4, 4, 4, 4, 4, 4, 4],
    notes: {
      [-5]: "Supportive teammate during peak July escalations; post shift changes earlier in chat.",
      [-4]: "Improved schedule consistency in August and kept customer follow-ups warm and clear.",
      [-3]: "Helpful cross-team coverage during September handoffs; keep ticket notes detailed.",
      [-2]: "Strong teamwork on shared client queues; share out-of-office updates sooner.",
      [-1]: "Consistent collaboration across support rotations; keep daily trackers updated.",
      [0]: "Strong teamwork during peak support days; share schedule updates earlier when stepping away.",
    },
  },
  // 18: Veer Gupta
  18: {
    q: [4, 4, 4, 4, 4, 4, 4],
    a: [4, 4, 4, 4, 4, 4, 4],
    t: [3, 3, 3, 3, 3, 3, 3],
    notes: {
      [-6]: "Thorough technical review notes and dependable delivery on June milestones.",
      [-5]: "Accurate July reconciliation scripts; keep status updates concise for non-tech leads.",
      [-4]: "High quality exports and reliable turnaround throughout August.",
      [-2]: "Resolved two tricky data-sync bugs cleanly; share brief blocker summaries earlier.",
      [-1]: "Consistent output quality; summarize trade-offs briefly when raising risks.",
      [0]: "High quality deliverables; practice summarizing technical blockers concisely for stakeholders.",
    },
  },
  // 19: Zoya Khan
  19: {
    q: [4, 4, 4, 4, 4, 4, 4],
    a: [5, 5, 5, 5, 5, 5, 5],
    t: [4, 5, 5, 4, 5, 5, 5],
    notes: {
      [-6]: "Reliable execution and welcoming coordination across all regional pods.",
      [-5]: "Punctual, accurate July reviews and proactive follow-ups on shared actions.",
      [-4]: "Consistently strong teamwork and zero missed deadlines across August deliverables.",
      [-3]: "Helped smooth out September handoffs between night and morning operations.",
      [-2]: "Maintained strong accuracy and kept shared status boards current every week.",
      [-1]: "Exemplary attendance and collaborative energy across November check-ins.",
      [0]: "Dependable execution and welcoming collaboration with teammates across all time zones.",
    },
  },
};

function buildReviewSpecs(): SeedReviewSpec[] {
  const specs: SeedReviewSpec[] = [];
  const offsets = [-6, -5, -4, -3, -2, -1, 0];

  for (const offset of offsets) {
    const missed = MISSED_BY_OFFSET[offset] ?? new Set<number>();
    const idxInSeq = offset + 6; // 0..6

    EMPLOYEES.forEach((emp, empIdx) => {
      if (missed.has(empIdx)) return;
      const baseline = EMPLOYEE_BASELINES[empIdx];
      if (!baseline || baseline.q.length === 0) return;

      specs.push({
        employeeId: emp.id,
        offsetMonths: offset,
        outputQuality: baseline.q[idxInSeq],
        attendance: baseline.a[idxInSeq],
        teamwork: baseline.t[idxInSeq],
        feedback:
          baseline.notes[offset] ??
          "Steady monthly delivery and consistent participation in team handoffs.",
      });
    });
  }

  return specs;
}

async function upsertAuthUser(
  supabase: SupabaseClient,
  account: SeedAccount,
  password: string,
  existingById: Map<string, string>,
  existingByEmail: Map<string, string>
): Promise<string> {
  const knownId = existingById.get(account.id)
    ? account.id
    : existingByEmail.get(account.email.toLowerCase());

  if (knownId) {
    const { error } = await supabase.auth.admin.updateUserById(knownId, {
      email: account.email,
      password,
      email_confirm: true,
      user_metadata: {
        display_name: account.displayName,
        role: account.role,
      },
    });
    if (error) {
      throw new Error(`Failed to update auth user ${account.email}: ${error.message}`);
    }
    return knownId;
  }

  const { data, error } = await supabase.auth.admin.createUser({
    id: account.id,
    email: account.email,
    password,
    email_confirm: true,
    user_metadata: {
      display_name: account.displayName,
      role: account.role,
    },
  });

  if (error || !data.user) {
    throw new Error(
      `Failed to create auth user ${account.email}: ${error?.message ?? "unknown error"}`
    );
  }

  return data.user.id;
}

async function main() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const demoPassword = process.env.DEMO_USER_PASSWORD;

  if (!supabaseUrl || !serviceRoleKey || !demoPassword) {
    throw new Error(
      "Missing required environment variables: NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, and DEMO_USER_PASSWORD must be set."
    );
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  const { data: userList, error: listError } = await supabase.auth.admin.listUsers({
    page: 1,
    perPage: 1000,
  });

  if (listError) {
    throw new Error(`Failed to list existing auth users: ${listError.message}`);
  }

  const existingById = new Map<string, string>();
  const existingByEmail = new Map<string, string>();
  for (const user of userList.users) {
    existingById.set(user.id, user.id);
    if (user.email) {
      existingByEmail.set(user.email.toLowerCase(), user.id);
    }
  }

  const managerUserId = await upsertAuthUser(
    supabase,
    MANAGER,
    demoPassword,
    existingById,
    existingByEmail
  );

  const employeeIdMap = new Map<string, string>();
  for (const employee of EMPLOYEES) {
    const actualId = await upsertAuthUser(
      supabase,
      employee,
      demoPassword,
      existingById,
      existingByEmail
    );
    employeeIdMap.set(employee.id, actualId);
  }

  const { error: managerProfileError } = await supabase.from("profiles").upsert(
    {
      id: managerUserId,
      display_name: MANAGER.displayName,
      role: "manager",
      manager_id: null,
    },
    { onConflict: "id" }
  );

  if (managerProfileError) {
    throw new Error(`Failed to upsert manager profile: ${managerProfileError.message}`);
  }

  const employeeProfiles = EMPLOYEES.map((emp) => ({
    id: employeeIdMap.get(emp.id)!,
    display_name: emp.displayName,
    role: "employee" as const,
    manager_id: managerUserId,
  }));

  const { error: empProfileError } = await supabase
    .from("profiles")
    .upsert(employeeProfiles, { onConflict: "id" });

  if (empProfileError) {
    throw new Error(`Failed to upsert employee profiles: ${empProfileError.message}`);
  }

  const seededEmployeeIds = Array.from(employeeIdMap.values());
  const { error: deleteReviewsError } = await supabase
    .from("reviews")
    .delete()
    .in("employee_id", seededEmployeeIds);

  if (deleteReviewsError) {
    throw new Error(`Failed to reset reviews: ${deleteReviewsError.message}`);
  }

  const currentMonth = getCurrentKolkataMonth();
  const reviewSpecs = buildReviewSpecs();
  const reviewRows = reviewSpecs.map((spec) => ({
    employee_id: employeeIdMap.get(spec.employeeId)!,
    manager_id: managerUserId,
    review_month: toMonthStartDate(shiftMonth(currentMonth, spec.offsetMonths)),
    output_quality: spec.outputQuality,
    attendance: spec.attendance,
    teamwork: spec.teamwork,
    feedback: spec.feedback,
  }));

  const { error: insertReviewsError } = await supabase.from("reviews").insert(reviewRows);

  if (insertReviewsError) {
    throw new Error(`Failed to insert seed reviews: ${insertReviewsError.message}`);
  }

  console.log(
    `Seeded 1 manager, ${EMPLOYEES.length} employees, and ${reviewRows.length} reviews across 7 months ending at IST cycle ${currentMonth} (current cycle: 12 submitted, 8 pending).`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
