// Row types mirroring supabase/migrations. Timestamps are ISO strings (UTC); dates are YYYY-MM-DD.

export type Audit = {
  created_at: string;
  created_by: string | null;
  updated_at: string;
  updated_by: string | null;
};

export type Household = Audit & {
  id: string;
  name: string;
  timezone: string;
};

export type Member = Audit & {
  id: string;
  household_id: string;
  display_name: string;
  role: "owner" | "member";
};

export type Device = {
  id: string;
  household_id: string;
  member_id: string;
  label: string | null;
  created_at: string;
  last_seen_at: string;
  revoked_at: string | null;
  revoked_by: string | null;
};

export type Invitation = {
  id: string;
  household_id: string;
  kind: "member" | "device";
  display_name: string | null;
  member_id: string | null;
  expires_at: string;
  created_at: string;
  created_by: string;
  redeemed_at: string | null;
  redeemed_by_member: string | null;
  revoked_at: string | null;
  revoked_by: string | null;
};

export type Pet = Audit & {
  id: string;
  household_id: string;
  name: string;
  breed: string | null;
  sex: "male" | "female" | null;
  date_of_birth: string | null;
  date_joined: string | null;
  photo_path: string | null;
  food_brand: string | null;
  food_per_meal_g: number | null;
  meals_per_day: number;
  training_goal_per_day: number;
  notes: string | null;
  /** "HH:MM:SS", any order. Empty until set in Settings → Routine. */
  meal_times: string[];
  /** Phone alert at each meal time (skipped if he's already been fed). */
  meal_alerts: boolean;
  /** Phone nudge 30 minutes after a meal time if no meal has been logged. */
  meal_missed_alerts: boolean;
  /** ISO weekday, 1 = Monday … 7 = Sunday. */
  weigh_in_day: number | null;
  weigh_in_time: string;
  weigh_in_alerts: boolean;
  /** Phone alert when he's gone his usual time without a toilet trip ("Due out"). */
  toilet_alerts: boolean;
};

export type ActivityCategory = "meal" | "toilet" | "sleep" | "activity";

export type MealType = "breakfast" | "lunch" | "dinner" | "extra";
export type Appetite = "all" | "most" | "some" | "none";
export type MealDetails = { meal_type: MealType; grams?: number; food?: string; appetite?: Appetite };

export type ToiletType = "wee" | "poo" | "both";
export type ToiletLocation = "outdoors" | "indoors" | "pad";
export type ToiletOutcome = "success" | "accident";
export type Consistency = "firm" | "normal" | "soft" | "runny";
export type ToiletDetails = {
  type: ToiletType;
  location: ToiletLocation;
  outcome: ToiletOutcome;
  consistency?: Consistency;
};

export type SleepKind = "nap" | "overnight";
export type SleepLocation = "crate" | "bed" | "pen" | "sofa" | "lap" | "other";
export type Whining = "none" | "some" | "lots";
export type SleepDetails = {
  kind: SleepKind;
  location?: SleepLocation;
  crated?: boolean;
  settled?: boolean;
  whining?: Whining;
};

export type PlayType = "walk" | "play" | "enrichment";
export type Energy = "low" | "medium" | "high";
export type PlayDetails = {
  type: PlayType;
  duration_min?: number;
  setting?: "indoor" | "outdoor";
  energy?: Energy;
};

export type ActivityDetails = MealDetails | ToiletDetails | SleepDetails | PlayDetails;

export type Activity = Audit & {
  id: string;
  household_id: string;
  pet_id: string;
  category: ActivityCategory;
  occurred_at: string;
  ended_at: string | null;
  details: ActivityDetails;
  notes: string | null;
};

export type SkillStatus = "not_started" | "learning" | "developing" | "consistent" | "mastered";

export type TrainingSkill = Audit & {
  id: string;
  household_id: string;
  pet_id: string;
  name: string;
  description: string | null;
  status: SkillStatus;
  introduced_on: string | null;
  notes: string | null;
  sort_order: number;
  is_default: boolean;
  archived_at: string | null;
};

export type TrainingSession = Audit & {
  id: string;
  household_id: string;
  pet_id: string;
  skill_id: string;
  occurred_at: string;
  duration_min: number | null;
  success: 1 | 2 | 3 | 4;
  notes: string | null;
};

export type SocialStatus = "not_introduced" | "introduced" | "comfortable" | "needs_practice";

export type Socialisation = Audit & {
  id: string;
  household_id: string;
  pet_id: string;
  name: string;
  description: string | null;
  status: SocialStatus;
  last_exposed_on: string | null;
  notes: string | null;
  sort_order: number;
  is_default: boolean;
};

export type WeightRecord = Audit & {
  id: string;
  household_id: string;
  pet_id: string;
  measured_on: string;
  weight_kg: number;
  notes: string | null;
};

export type MemoryCategory = "everyday" | "first" | "training" | "adventure" | "family" | "health" | "other";

export type Memory = Audit & {
  id: string;
  household_id: string;
  pet_id: string;
  photo_path: string | null;
  caption: string | null;
  taken_on: string;
  category: MemoryCategory;
  is_milestone: boolean;
  milestone_title: string | null;
};

export type ReminderRepeat = "none" | "daily" | "weekly" | "monthly";
/** Minutes before its time that a reminder alerts phones. */
export type ReminderAlert = 0 | 15 | 30 | 60 | 120 | 1440;

export type Reminder = Audit & {
  id: string;
  household_id: string;
  pet_id: string | null;
  title: string;
  due_at: string;
  repeat: ReminderRepeat;
  alert_before_minutes: ReminderAlert;
  notes: string | null;
  completed_at: string | null;
  completed_by: string | null;
};

export type Tables = {
  households: Household;
  household_members: Member;
  pets: Pet;
  activities: Activity;
  training_skills: TrainingSkill;
  training_sessions: TrainingSession;
  socialisation_experiences: Socialisation;
  weight_records: WeightRecord;
  memories: Memory;
  reminders: Reminder;
};

export type TableName = keyof Tables;

export type HouseholdContext = {
  household: { id: string; name: string; timezone: string };
  member: { id: string; display_name: string; role: "owner" | "member" };
  device_id: string;
};
