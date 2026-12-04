import {
  renderFeedbackText,
  type FeedbackCard,
  type PracticeFeedback
} from "../experience/feedback";
import { authorName, type ToolItem } from "./toolState";

export function buildFeedbackText(
  record: PracticeFeedback,
  item: ToolItem
): string | null {
  const sourceUrl = item.view.canonicalUrl;
  if (!sourceUrl) return null;
  const card: FeedbackCard = {
    cardId: item.id,
    claim: item.card.claim,
    conditions:
      item.view.conditions.kind === "stated" ? [...item.view.conditions.items] : [],
    authorDisplay: authorName(item.view),
    sourceUrl
  };
  return renderFeedbackText(record, card);
}
