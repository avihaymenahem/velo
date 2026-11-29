/**
 * Search components: CommandPalette, SearchBar, ShortcutsHelp, AskInbox.
 * Shortcut desc/category strings from src/constants/shortcuts.ts are wrapped in
 * t() at the render site; their translations live in constants.ts.
 */
export const search: Record<string, string> = {
  // CommandPalette
  "Type a command...": "输入命令...",
  "No commands found": "未找到命令",
  "Go to Inbox": "前往收件箱",
  "Go to Starred": "前往已加星标",
  "Go to Sent": "前往已发送",
  "Go to Drafts": "前往草稿",
  "Go to Snoozed": "前往已延后",
  "Go to Trash": "前往垃圾箱",
  "Go to All Mail": "前往全部邮件",
  "Compose New Email": "写新邮件",
  "Close Thread": "关闭会话",
  "Not Spam": "非垃圾邮件",
  "Report Spam": "举报垃圾邮件",
  "Create Task": "创建任务",
  "Create Task from Email (AI)": "从邮件创建任务（AI）",
  "View Tasks": "查看任务",
  "Toggle Task Panel": "切换任务面板",
  // "Ask AI about your inbox" is also a shortcut desc — its translation lives in constants.ts
  "Toggle Sidebar": "切换侧边栏",
  "Switch to Light Theme": "切换到浅色主题",
  "Switch to Dark Theme": "切换到深色主题",
  "Use System Theme": "跟随系统主题",
  "Insert: {name}": "插入：{name}",
  "Navigation": "导航",
  "Actions": "操作",

  // SearchBar
  "Search... (from: to: has:attachment)": "搜索... (from: to: has:attachment)",
  "Save as Smart Folder": "保存为智能文件夹",

  // ShortcutsHelp
  "Keyboard Shortcuts": "键盘快捷键",

  // AskInbox
  "Ask My Inbox": "智能问邮箱",
  "Ask a question about your emails...": "询问有关邮件的问题...",
  "Sorry, something went wrong. Please check your AI configuration and try again.": "抱歉，出了点问题。请检查 AI 配置后重试。",
  "Searching your inbox...": "正在搜索收件箱...",
  "Sources ({count})": "来源（{count}）",
  "(no subject)": "（无主题）",
  "Ask another question": "再问一个问题",
  "Ask anything about your emails — meetings, conversations, attachments, and more.": "可以询问任何与邮件相关的问题——会议、往来对话、附件等。",
};
