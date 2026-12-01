/**
 * Shared UI components: ContextMenuPortal (context menu labels and quoted
 * reply/forward headers), DndProvider (drag overlay), OfflineBanner,
 * UnsyncedFoldersBanner.
 * EmptyState, Skeleton, ContextMenu and the illustrations render only
 * prop-driven or graphical content — no dictionary entries needed.
 * Note: "{count} conversations", "{count} selected", "Clear selection",
 * "Try a different search term" and "Syncing..." are defined in windows.ts.
 */
export const ui: Record<string, string> = {
  // DndProvider drag overlay
  "1 conversation": "1 个会话",

  // OfflineBanner
  "You're offline — changes will sync when you reconnect": "你已离线——恢复连接后将同步更改",

  // UnsyncedFoldersBanner
  "Search only covers synced folders — {{count}} not synced yet":
    "搜索仅覆盖已同步的目录——还有 {{count}} 个目录未同步",
  "Sync all folders": "同步全部目录",

  // Context menus — sidebar labels & folders
  "Sync this folder": "同步此文件夹",
  "Delete label": "删除标签",

  // Context menus — thread actions
  "Delete Permanently": "永久删除",
  "Unstar": "取消星标",
  "Star": "加星标",
  "Snooze...": "延后...",
  "Unpin": "取消置顶",
  "Pin": "置顶",
  "Unmute": "取消静音",
  "Mute": "静音",
  "Not Spam": "非垃圾邮件",
  "Report Spam": "举报垃圾邮件",
  "Apply Label": "应用标签",
  "Move to Folder": "移至文件夹",
  "Move to Category": "移至分类",
  "Quick Steps": "快速操作",
  "Open in New Window": "在新窗口中打开",
  "Copy Message Text": "复制邮件文本",
  "View Source": "查看源码",
  "Thread": "会话",

  // Quoted reply / forwarded message headers
  "On {date}, {from} wrote:": "{date}，{from} 写道：",
  "---------- Forwarded message ---------": "---------- 转发的邮件 ---------",
  "From:": "发件人：",
  "Date:": "日期：",
  "Subject:": "主题：",
  "To:": "收件人：",

  // UpdateToast
  "Velo v{version} is available": "Velo v{version} 有可用更新",
  "Later": "稍后",
  "Updating...": "更新中...",
  "Update Now": "立即更新",

  // ErrorBoundary
  "Something went wrong": "出错了",
  "An unexpected error occurred": "发生了意外错误",
  "Try again": "重试",
};
