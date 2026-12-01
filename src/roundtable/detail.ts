/** 圆桌详情页视图模型：固定九区块，首屏直接给出席位与分歧数。 */

import type {
  ChangelogEntry,
  Disagreement,
  Roundtable,
  SourceRef
} from "../data/schema";
import { summarizePractice } from "./practice";

export interface DetailState {
  favorite?: boolean;
  grantedCapabilities?: readonly string[];
}

export interface SeatCardSummary {
  card_id: string;
  claim: string;
  conditions: readonly string[];
  source: SourceRef;
  noteLabel: "我的笔记" | null;
}

export interface SeatSummary {
  seat_id: string;
  scope: string;
  authorDisplay: string;
  badges: readonly string[];
  verified: boolean;
  versionsLabel: string;
  seat_revision: number;
  cards: readonly SeatCardSummary[];
}

export type DetailSection =
  | { kind: "header"; title: string; topic: string; edition: string; summary: string; draftLabel: string | null }
  | { kind: "metrics"; favorite: boolean; participantCount: number; usefulCount: number; notUsefulCount: number }
  | { kind: "curator"; display: string; role: string; verified: boolean }
  | { kind: "scopes"; items: readonly { seat_id: string; scope: string }[] }
  | { kind: "consensus"; items: readonly { statement: string; supporterCount: number; sourceCount: number }[] }
  | { kind: "disagreements"; count: number; emptyText: string | null; items: readonly Disagreement[] }
  | { kind: "seats"; items: readonly SeatSummary[] }
  | { kind: "capabilities"; tools: readonly string[]; permissions: readonly string[]; granted: readonly string[]; notes: string }
  | { kind: "changelog"; items: readonly ChangelogEntry[] };

export interface RoundtableDetail {
  firstScreen: {
    summary: string;
    disagreementCount: number;
    seatCount: number;
    draftLabel: string | null;
  };
  sections: readonly DetailSection[];
}

export function buildRoundtableDetail(table: Roundtable, state: DetailState = {}): RoundtableDetail {
  const disagreementCount = table.disagreements.length;
  const summary = `${table.seats.length} 位答主，1 张桌子，${disagreementCount} 处仍有分歧`;
  const draftLabel = table.draft ? "AI 起草，未经桌主确认" : null;
  const practice = summarizePractice(table.seats.flatMap((seat) => seat.cards));

  const seats: SeatSummary[] = table.seats.map((seat) => ({
    seat_id: seat.seat_id,
    scope: seat.scope,
    authorDisplay: seat.author?.display ?? "作者信息不可用",
    badges: seat.author?.badges ?? [],
    verified: seat.author?.verified ?? false,
    versionsLabel: seat.applies_to.versions ?? "条件未说明",
    seat_revision: seat.seat_revision,
    cards: seat.cards.map((card) => ({
      card_id: card.card_id,
      claim: card.claim,
      conditions: card.conditions,
      source: card.source,
      noteLabel: card.note ? "我的笔记" : null
    }))
  }));

  return {
    firstScreen: {
      summary,
      disagreementCount,
      seatCount: table.seats.length,
      draftLabel
    },
    sections: [
      {
        kind: "header",
        title: table.title,
        topic: table.topic.primary,
        edition: table.period.edition,
        summary,
        draftLabel
      },
      {
        kind: "metrics",
        favorite: state.favorite === true,
        participantCount: table.seats.length,
        usefulCount: practice.useful,
        notUsefulCount: practice.notUseful
      },
      {
        kind: "curator",
        display: table.curator.display,
        role: table.curator.role,
        verified: table.curator.verified
      },
      {
        kind: "scopes",
        items: table.seats.map((seat) => ({ seat_id: seat.seat_id, scope: seat.scope }))
      },
      {
        kind: "consensus",
        items: table.consensus.map((entry) => ({
          statement: entry.statement,
          supporterCount: new Set(entry.supported_by).size,
          sourceCount: entry.source_count
        }))
      },
      {
        kind: "disagreements",
        count: disagreementCount,
        emptyText: disagreementCount === 0 ? "这桌暂无分歧" : null,
        items: table.disagreements
      },
      { kind: "seats", items: seats },
      {
        kind: "capabilities",
        tools: table.capabilities.tools,
        permissions: table.capabilities.permissions,
        granted: state.grantedCapabilities ?? [],
        notes: table.capabilities.notes
      },
      { kind: "changelog", items: table.changelog }
    ]
  };
}
