/** Agreed terms use minutes and local currency minor units. */
export interface PayProfile {
  id: string;
  name: string;
  dayMinutes: number;
  guaranteeMinutes?: number;
  /** Optional minimum rest between reported release and the next paid call.
   *  Absent means no threshold — no statutory default is applied. */
  minimumRestMinutes?: number;
  tiers: { afterMinutes: number; multiplier: number }[];
  roundMinutes: number;
  paidBreaks: boolean;
  startStage: string;
  retired?: boolean;
}

export interface PayRate {
  unit: 'hour' | 'day' | 'flat';
  cents: number;
  currency: string;
  fx: number;
  lineId?: string;
  versionId?: string;
  description?: string;
}

export interface PayAssignment {
  profileId?: string;
  rate?: PayRate;
  /** Only set after resolving a possible duplicate assignment for this day. */
  disposition?: 'separate' | 'covered';
}

export interface PaySettings {
  profiles: PayProfile[];
  departments?: Record<string, string>;
  people?: Record<string, PayAssignment>;
}

export interface CapturedPay {
  currency: string;
  settings: PaySettings;
  /** Keys: crew:<slotId> or cast:<key>. */
  sources: Record<string, {
    rate?: PayRate;
    issue?: string;
    stages?: Record<string, string>;
  }>;
}
