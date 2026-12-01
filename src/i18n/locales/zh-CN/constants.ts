// Keyboard shortcut descriptions/category names (from src/constants/shortcuts.ts)
// and color theme names (from src/constants/themes.ts).
// Render sites wrap these in t(); the English source string is the key.
export const constants: Record<string, string> = {
  // --- Shortcut categories ---
  "Navigation": "导航",
  "Actions": "操作",
  "App": "应用",

  // --- Navigation shortcuts ---
  "Next thread": "下一封会话",
  "Previous thread": "上一封会话",
  "Open thread": "打开会话",
  "Next message in thread": "会话中的下一封邮件",
  "Previous message in thread": "会话中的上一封邮件",
  "Go to Inbox": "前往收件箱",
  "Go to Starred": "前往已加星标",
  "Go to Sent": "前往已发送",
  "Go to Drafts": "前往草稿",
  "Go to Primary": "前往主邮件",
  "Go to Updates": "前往动态",
  "Go to Promotions": "前往推广",
  "Go to Social": "前往社交",
  "Go to Newsletters": "前往订阅邮件",
  "Go to Tasks": "前往任务",
  "Go to Attachments": "前往附件",
  "Close / Go back": "关闭 / 返回",

  // --- Action shortcuts ---
  "Compose new email": "写新邮件",
  "Reply": "回复",
  "Reply All": "全部回复",
  "Forward": "转发",
  "Archive": "归档",
  "Delete": "删除",
  "Report Spam / Not Spam": "举报垃圾邮件 / 非垃圾邮件",
  "Star / Unstar": "加星标 / 取消星标",
  "Pin / Unpin": "置顶 / 取消置顶",
  "Unsubscribe": "退订",
  "Mute / Unmute": "静音 / 取消静音",
  "Create task from email (AI)": "从邮件创建任务（AI）",
  "Move to folder/label": "移至文件夹/标签",
  "Select all": "全选",
  "Select all from here": "从此处全选",

  // --- App shortcuts ---
  "Command palette": "命令面板",
  "Toggle sidebar": "切换侧边栏",
  "Send email": "发送邮件",
  "Ask AI about your inbox": "向 AI 询问收件箱",
  "Show keyboard shortcuts": "显示键盘快捷键",
  "Sync current folder": "同步当前文件夹",

  // --- Calendar shortcuts ---
  "Calendar: go to today": "日历：回到今天",
  "Calendar: previous period": "日历：上一时间段",
  "Calendar: next period": "日历：下一时间段",
  "Calendar: switch to day view": "日历：切换到日视图",
  "Calendar: switch to week view": "日历：切换到周视图",
  "Calendar: switch to month view": "日历：切换到月视图",
  "Calendar: create event": "日历：新建事件",

  // --- Color theme names (src/constants/themes.ts) ---
  "Indigo": "靛蓝",
  "Rose": "玫瑰红",
  "Emerald": "祖母绿",
  "Amber": "琥珀色",
  "Sky": "天蓝色",
  "Violet": "紫罗兰色",
  "Orange": "橙色",
  "Slate": "石板灰",
};
