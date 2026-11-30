/**
 * App root, pop-out window roots (ThreadWindow, ComposerWindow), and
 * remaining layout shell components (EmailList, ReadingPane, TitleBar).
 * MailLayout has no user-visible strings.
 */
export const windows: Record<string, string> = {
  // App root — initial loading & sync status bar
  "Loading your inbox...": "正在加载收件箱...",
  "Database initialization failed": "数据库初始化失败",
  "Restart the app and try again. If the problem persists, your database may need repair.":
    "请重启应用后重试。若问题持续存在，数据库可能需要修复。",
  "Syncing...": "正在同步...",
  "Syncing: {current}/{total} messages": "正在同步：{current}/{total} 封邮件",
  "Syncing messages...": "正在同步邮件...",
  "Syncing labels...": "正在同步标签...",
  "Syncing folders...": "正在同步文件夹...",
  "Syncing folders ({current}/{total})": "正在同步文件夹（{current}/{total}）",
  "Checking for new mail...": "正在检查新邮件...",
  "Syncing {count} accounts · {current}/{total}": "正在同步 {count} 个账户 · {current}/{total}",
  "Syncing {count} accounts": "正在同步 {count} 个账户",
  "Building threads... ({current}/{total})": "正在构建会话...（{current}/{total}）",
  "Building threads...": "正在构建会话...",
  "Sync complete": "同步完成",
  "Sync failed": "同步失败",
  "Sync failed: {error}": "同步失败：{error}",

  // Thread pop-out window
  "Loading thread...": "正在加载会话...",
  "Missing thread or account parameter": "缺少会话或账户参数",
  "Thread not found": "未找到会话",
  "Failed to load thread": "加载会话失败",

  // Composer pop-out window
  "Loading composer...": "正在加载写邮件窗口...",
  "Failed to load composer": "加载写邮件窗口失败",

  // EmailList — header & list
  "Smart Folder": "智能文件夹",
  "Inbox — {category}": "收件箱 — {category}",
  "inbox": "收件箱",
  "starred": "已加星标",
  "snoozed": "已延后",
  "sent": "已发送",
  "drafts": "草稿",
  "trash": "垃圾箱",
  "spam": "垃圾邮件",
  "all": "全部邮件",
  "{count} conversations": "{count} 个会话",
  "{count} selected": "已选择 {count} 个",
  "Archive selected": "归档所选",
  "Delete selected": "删除所选",
  "Not spam": "非垃圾邮件",
  "Report spam": "举报垃圾邮件",
  "Clear selection": "取消选择",
  "Other emails": "其他邮件",
  "Loading more...": "正在加载更多...",
  "All conversations loaded": "已加载全部会话",

  // EmailList — empty states
  "No results found": "未找到结果",
  "Try a different search term": "请尝试其他搜索词",
  "No {filter} emails": "没有{filter}邮件",
  "Try changing the filter": "请尝试更改筛选条件",
  "No account connected": "未连接账户",
  "Add an email account to get started": "添加邮箱账户即可开始使用",
  "Primary is clear": "主邮件已清空",
  "No important conversations": "没有重要会话",
  "No updates": "没有动态",
  "Notifications and transactional emails appear here": "通知和交易类邮件会显示在这里",
  "No promotions": "没有推广邮件",
  "Marketing and promotional emails appear here": "营销和推广邮件会显示在这里",
  "No social emails": "没有社交邮件",
  "Social network notifications appear here": "社交网络通知会显示在这里",
  "No newsletters": "没有订阅邮件",
  "Newsletters and subscriptions appear here": "简报和订阅内容会显示在这里",
  "You're all caught up": "全部处理完毕",
  "No new conversations": "没有新会话",
  "No starred conversations": "没有已加星标的会话",
  "Star emails to find them here": "为邮件加星标，即可在此找到",
  "No snoozed emails": "没有已延后的邮件",
  "Snoozed emails will appear here": "已延后的邮件会显示在这里",
  "No sent messages": "没有已发送的邮件",
  "No drafts": "没有草稿",
  "Trash is empty": "垃圾箱为空",
  "No spam": "没有垃圾邮件",
  "Looking good!": "一切正常！",
  "No emails yet": "还没有邮件",
  "No matching emails": "没有匹配的邮件",
  "Try adjusting the smart folder query": "请尝试调整智能文件夹的搜索条件",
  "Nothing here": "此处没有任何内容",
  "No conversations with this label": "没有使用此标签的会话",

  // ReadingPane
  "Select an email to read": "选择一封邮件进行阅读",

  // TitleBar window controls
  "Minimize": "最小化",
  "Maximize": "最大化",
  "Restore": "还原",

  // Sync error formatting (src/utils/networkErrors.ts)
  "Authentication failed — check your password": "认证失败——请检查密码",
  "Connection timed out — check your internet or server settings": "连接超时——请检查网络或服务器设置",
  "Secure connection failed — check security settings": "安全连接失败——请检查安全设置",
  "Could not reach mail server — check address and port": "无法连接邮件服务器——请检查地址和端口",
  "Server not found — check hostname": "未找到服务器——请检查主机名",
};
