import { ApiError } from "./api-client";

const MESSAGES: Record<string, string> = {
  forbidden: "你没有权限做这个操作",
  not_found: "找不到了，可能已被别人改动，请刷新页面",
  owner_only: "只有老板可以改老板的资料",
  cannot_change_self: "不能停用自己或改自己的角色",
  employee_inactive: "这位员工已停用，先恢复再设置登录",
  username_taken: "这个用户名已经有人用了，换一个",
  unknown_site: "这个工地不存在或已归档",
  unknown_place: "这个仓库或工具车不存在，或已停用",
  warehouse_stays: "仓库不能停用，也不用指定司机",
  unknown_employee: "有员工不存在或已停用",
  ai_unavailable: "这里没有接 AI，请先手动操作",
  ai_refused: "AI 没有处理这句话，换个说法试试",
  ai_unparseable: "AI 的回答不完整，请再试一次",
  already_resolved: "这条提议已经处理过了",
  unresolved: "还有没认出来的人或工地，请先告诉 AI 是哪个",
  conversation_not_found: "找不到之前的对话，请重新说一遍",
  material_exists: "材料清单里已经有这一项了，看看是不是停用了",
  unknown_room_or_level: "房间结构已被别人改动，请刷新后再改",
};

/** What to show the user when an API call fails. */
export function errorText(err: unknown): string {
  if (!(err instanceof ApiError)) return "连不上服务器，请检查网络后再试";
  const code = (err.body as { error?: unknown } | null)?.error;
  if (typeof code === "string" && MESSAGES[code]) return MESSAGES[code];
  if (err.status === 400) return "填写的内容不正确，请检查";
  return `出错了，请稍后再试（${err.status}）`;
}
