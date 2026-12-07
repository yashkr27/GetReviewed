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
  // 8 Pending in current cycle
  { id: "00000000-0000-4000-8000-000000000002", displayName: "Priya Nair", email: "priya.nair@crystalpeople.demo", role: "employee" },
  { id: "00000000-0000-4000-8000-000000000003", displayName: "Rohan Das", email: "rohan.das@crystalpeople.demo", role: "employee" },
  { id: "00000000-0000-4000-8000-000000000004", displayName: "Meera Iyer", email: "meera.iyer@crystalpeople.demo", role: "employee" },
  { id: "00000000-0000-4000-8000-000000000005", displayName: "Arjun Patel", email: "arjun.patel@crystalpeople.demo", role: "employee" },
  { id: "00000000-0000-4000-8000-000000000006", displayName: "Dev Roy", email: "dev.roy@crystalpeople.demo", role: "employee" },
  { id: "00000000-0000-4000-8000-000000000007", displayName: "Ishita Shah", email: "ishita.shah@crystalpeople.demo", role: "employee" },
  { id: "00000000-0000-4000-8000-000000000008", displayName: "Karan Jain", email: "karan.jain@crystalpeople.demo", role: "employee" },
  { id: "00000000-0000-4000-8000-000000000009", displayName: "Leena Paul", email: "leena.paul@crystalpeople.demo", role: "employee" },
  // 12 Submitted in current cycle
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

const REVIEW_SPECS: SeedReviewSpec[] = [
  // Priya Nair (Pending current month; missing month at -2 to verify chart gap)
  {
    employeeId: EMPLOYEES[0].id,
    offsetMonths: -1,
    outputQuality: 4,
    attendance: 4,
    teamwork: 3,
    feedback: "Share handoff notes before the weekly rollout so teammates can review dependencies earlier.",
  },
  {
    employeeId: EMPLOYEES[0].id,
    offsetMonths: -3,
    outputQuality: 3,
    attendance: 4,
    teamwork: 2,
    feedback: "First draft captured key decisions. Add a short recap after handoffs so teammates know what changed.",
  },
  // Rohan Das (EMPLOYEES[1]): intentionally NO reviews (tests first-review & no-prior-review state)
  // Meera Iyer
  {
    employeeId: EMPLOYEES[2].id,
    offsetMonths: -1,
    outputQuality: 4,
    attendance: 5,
    teamwork: 4,
    feedback: "Consistently verified edge cases on client exports and stayed ahead of sprint milestones.",
  },
  {
    employeeId: EMPLOYEES[2].id,
    offsetMonths: -2,
    outputQuality: 4,
    attendance: 4,
    teamwork: 4,
    feedback: "Strong onboarding support for new operations analysts. Keep documenting runbook updates.",
  },
  // Arjun Patel
  {
    employeeId: EMPLOYEES[3].id,
    offsetMonths: -1,
    outputQuality: 3,
    attendance: 4,
    teamwork: 3,
    feedback: "Completed reconciliation tasks accurately; raise blockers a day earlier during standup.",
  },
  // Dev Roy
  {
    employeeId: EMPLOYEES[4].id,
    offsetMonths: -2,
    outputQuality: 3,
    attendance: 3,
    teamwork: 4,
    feedback: "Helpful pairing across pods. Double-check summary totals before sending client drafts.",
  },
  // Ishita Shah
  {
    employeeId: EMPLOYEES[5].id,
    offsetMonths: -1,
    outputQuality: 5,
    attendance: 5,
    teamwork: 4,
    feedback: "Zero defects across monthly billing audits and clear async updates throughout the week.",
  },
  {
    employeeId: EMPLOYEES[5].id,
    offsetMonths: -2,
    outputQuality: 4,
    attendance: 5,
    teamwork: 4,
    feedback: "Reliable delivery under tight deadlines. Continue mentoring newer teammates on QA checks.",
  },
  // Karan Jain
  {
    employeeId: EMPLOYEES[6].id,
    offsetMonths: -1,
    outputQuality: 3,
    attendance: 4,
    teamwork: 3,
    feedback: "Steady progress on support escalations. Add concise root-cause notes when closing tickets.",
  },
  // Leena Paul
  {
    employeeId: EMPLOYEES[7].id,
    offsetMonths: -2,
    outputQuality: 4,
    attendance: 4,
    teamwork: 5,
    feedback: "Facilitated smooth cross-team handoffs and stepped in proactively when schedules shifted.",
  },
  {
    employeeId: EMPLOYEES[7].id,
    offsetMonths: -4,
    outputQuality: 3,
    attendance: 4,
    teamwork: 4,
    feedback: "Good ramp-up on reporting templates. Keep validating source timestamps before export.",
  },

  // --- 12 Submitted in current cycle ---
  // Aarav Mehta (7 months of history to verify 6-month trend window + older timeline rows)
  {
    employeeId: EMPLOYEES[8].id,
    offsetMonths: 0,
    outputQuality: 5,
    attendance: 5,
    teamwork: 4,
    feedback: "Delivered the Q4 audit package early with complete documentation and clear stakeholder notes.",
  },
  {
    employeeId: EMPLOYEES[8].id,
    offsetMonths: -1,
    outputQuality: 4,
    attendance: 5,
    teamwork: 4,
    feedback: "Maintained high accuracy across all data pipelines and helped unblock two teammate reviews.",
  },
  {
    employeeId: EMPLOYEES[8].id,
    offsetMonths: -2,
    outputQuality: 4,
    attendance: 4,
    teamwork: 4,
    feedback: "Clean handoffs and timely status updates. Keep sharing checklist templates with the pod.",
  },
  {
    employeeId: EMPLOYEES[8].id,
    offsetMonths: -3,
    outputQuality: 4,
    attendance: 4,
    teamwork: 3,
    feedback: "Strong analytical rigor; invite operations earlier when schema assumptions change.",
  },
  {
    employeeId: EMPLOYEES[8].id,
    offsetMonths: -4,
    outputQuality: 3,
    attendance: 4,
    teamwork: 3,
    feedback: "Solid execution on weekly deliverables with reliable attendance across core hours.",
  },
  {
    employeeId: EMPLOYEES[8].id,
    offsetMonths: -5,
    outputQuality: 3,
    attendance: 4,
    teamwork: 3,
    feedback: "Built a clean baseline tracker; add brief summaries for non-technical reviewers.",
  },
  {
    employeeId: EMPLOYEES[8].id,
    offsetMonths: -6,
    outputQuality: 3,
    attendance: 3,
    teamwork: 3,
    feedback: "Good initial month learning the monthly review cadence and team conventions.",
  },

  // Aditi Rao (current + history with missing month -4)
  {
    employeeId: EMPLOYEES[9].id,
    offsetMonths: 0,
    outputQuality: 5,
    attendance: 4,
    teamwork: 4,
    feedback: "Your release checklist caught two missing approvals before handoff. Next cycle, add an owner and due date to every open approval.",
  },
  {
    employeeId: EMPLOYEES[9].id,
    offsetMonths: -1,
    outputQuality: 4,
    attendance: 4,
    teamwork: 4,
    feedback: "Your rollout checklist made the handoff easier to follow. Keep including an owner and due date on each action.",
  },
  {
    employeeId: EMPLOYEES[9].id,
    offsetMonths: -2,
    outputQuality: 4,
    attendance: 4,
    teamwork: 3,
    feedback: "Resolved four reporting discrepancies before sign-off. Include a short decision log for faster handoffs.",
  },
  {
    employeeId: EMPLOYEES[9].id,
    offsetMonths: -3,
    outputQuality: 3,
    attendance: 4,
    teamwork: 3,
    feedback: "The roster audit was accurate. Send the exception list to operations before the weekly sync.",
  },
  {
    employeeId: EMPLOYEES[9].id,
    offsetMonths: -5,
    outputQuality: 3,
    attendance: 3,
    teamwork: 3,
    feedback: "Consistent execution during onboarding; ask questions early when requirements are ambiguous.",
  },

  // Remaining 10 current-cycle submitted employees
  {
    employeeId: EMPLOYEES[10].id,
    offsetMonths: 0,
    outputQuality: 4,
    attendance: 4,
    teamwork: 4,
    feedback: "Prepared the weekly handoff notes cleanly and followed up on all open questions before Friday.",
  },
  {
    employeeId: EMPLOYEES[10].id,
    offsetMonths: -1,
    outputQuality: 3,
    attendance: 4,
    teamwork: 3,
    feedback: "Accurate deliverables overall. Keep flagging external dependencies mid-week.",
  },
  {
    employeeId: EMPLOYEES[11].id,
    offsetMonths: 0,
    outputQuality: 4,
    attendance: 5,
    teamwork: 4,
    feedback: "Always punctual for client syncs and thorough in reviewing peer pull requests.",
  },
  {
    employeeId: EMPLOYEES[11].id,
    offsetMonths: -1,
    outputQuality: 4,
    attendance: 4,
    teamwork: 4,
    feedback: "Balanced sprint workload well and shared clear documentation for recurring tasks.",
  },
  {
    employeeId: EMPLOYEES[12].id,
    offsetMonths: 0,
    outputQuality: 4,
    attendance: 4,
    teamwork: 5,
    feedback: "Great cross-functional communication and proactive support during the migration window.",
  },
  {
    employeeId: EMPLOYEES[13].id,
    offsetMonths: 0,
    outputQuality: 3,
    attendance: 4,
    teamwork: 3,
    feedback: "Met expectations on core tickets; focus on adding verification steps to closeout notes.",
  },
  {
    employeeId: EMPLOYEES[14].id,
    offsetMonths: 0,
    outputQuality: 4,
    attendance: 4,
    teamwork: 4,
    feedback: "Consistent accuracy across weekly reports and helpful feedback in design critiques.",
  },
  {
    employeeId: EMPLOYEES[15].id,
    offsetMonths: 0,
    outputQuality: 5,
    attendance: 4,
    teamwork: 4,
    feedback: "Automated two repetitive data checks, saving the team significant review time each Friday.",
  },
  {
    employeeId: EMPLOYEES[16].id,
    offsetMonths: 0,
    outputQuality: 4,
    attendance: 5,
    teamwork: 4,
    feedback: "Reliable schedule adherence and thoughtful collaboration on shared release notes.",
  },
  {
    employeeId: EMPLOYEES[17].id,
    offsetMonths: 0,
    outputQuality: 3,
    attendance: 3,
    teamwork: 4,
    feedback: "Strong teamwork during peak support days; share schedule updates earlier when stepping away.",
  },
  {
    employeeId: EMPLOYEES[18].id,
    offsetMonths: 0,
    outputQuality: 4,
    attendance: 4,
    teamwork: 3,
    feedback: "High quality deliverables; practice summarizing technical blockers concisely for stakeholders.",
  },
  {
    employeeId: EMPLOYEES[19].id,
    offsetMonths: 0,
    outputQuality: 4,
    attendance: 5,
    teamwork: 5,
    feedback: "Dependable execution and welcoming collaboration with teammates across all time zones.",
  },
];

async function upsertAuthUser(
  supabase: SupabaseClient,
  account: SeedAccount,
  password: string,
  existingById: Map<string, string>,
  existingByEmail: Map<string, string>
): Promise<string> {
  const knownId = existingById.get(account.id) ? account.id : existingByEmail.get(account.email.toLowerCase());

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
    throw new Error(`Failed to create auth user ${account.email}: ${error?.message ?? "unknown error"}`);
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

  // Upsert manager profile first so employee FK manager_id is satisfied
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
  const reviewRows = REVIEW_SPECS.map((spec) => ({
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
    `Seeded 1 manager, ${EMPLOYEES.length} employees, and ${reviewRows.length} reviews for current IST cycle ${currentMonth} (12 submitted, 8 pending).`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
