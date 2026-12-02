export type PageId =
  | "today"
  | "chat"
  | "workbench"
  | "discover"
  | "topics"
  | "roundtable"
  | "workshop"
  | "favorites"
  | "settings";

export const PAGE_TITLES: Record<PageId, string> = {
  today: "今天",
  chat: "对话",
  workbench: "工作台",
  discover: "发现",
  topics: "话题",
  roundtable: "圆桌",
  workshop: "共进工坊",
  favorites: "我的收藏",
  settings: "设置"
};
