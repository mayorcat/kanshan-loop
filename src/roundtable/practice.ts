/** 结构化实践记录汇总：按版本分组，少于 5 条只显示原始条数。 */

import type { ExperienceCard, PracticeRecord } from "../data/schema";

export interface EnvironmentPracticeSummary {
  environment: string;
  useful: number;
  partial: number;
  notUseful: number;
}

export interface PracticeSummary {
  total: number;
  useful: number;
  partial: number;
  notUseful: number;
  byEnvironment: readonly EnvironmentPracticeSummary[];
  showPercentage: boolean;
  failureFocus: string | null;
}

function environmentLabel(record: PracticeRecord): string {
  return record.environment?.trim() || "未注明版本";
}

export function summarizePractice(cards: readonly ExperienceCard[]): PracticeSummary {
  const records = cards.flatMap((card) => card.practice);
  const groups = new Map<string, { useful: number; partial: number; notUseful: number }>();
  let useful = 0;
  let partial = 0;
  let notUseful = 0;

  for (const record of records) {
    const environment = environmentLabel(record);
    const group = groups.get(environment) ?? { useful: 0, partial: 0, notUseful: 0 };
    if (record.result === "useful") {
      group.useful += 1;
      useful += 1;
    } else if (record.result === "partial") {
      group.partial += 1;
      partial += 1;
    } else {
      group.notUseful += 1;
      notUseful += 1;
    }
    groups.set(environment, group);
  }

  const byEnvironment = [...groups.entries()]
    .map(([environment, counts]) => ({ environment, ...counts }))
    .sort((a, b) => b.notUseful - a.notUseful || a.environment.localeCompare(b.environment));
  const failureFocus = byEnvironment.find((group) => group.notUseful > 0)?.environment ?? null;

  return {
    total: records.length,
    useful,
    partial,
    notUseful,
    byEnvironment,
    showPercentage: records.length >= 5,
    failureFocus
  };
}
