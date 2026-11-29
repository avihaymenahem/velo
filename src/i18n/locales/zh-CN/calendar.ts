/**
 * Calendar components: CalendarPage, CalendarToolbar, CalendarReauthBanner,
 * DayView, WeekView, MonthView, EventCard, EventCreateModal, CalendarList,
 * EventDetailModal. Shared keys (OK/Cancel/Delete/Save/Today/…) live in
 * common.ts.
 */
export const calendar: Record<string, string> = {
  // CalendarPage
  "Connect an account to use Calendar": "连接账户后才能使用日历",
  "Calendar is not configured for this account.": "此账户尚未配置日历。",
  "For IMAP accounts, configure CalDAV in Settings.": "IMAP 账户请在设置中配置 CalDAV。",
  "Calendar access is still denied after re-authorization. Make sure the Google Calendar API is enabled in your Google Cloud Console project. Visit console.cloud.google.com → APIs & Services → Enable the \"Google Calendar API\".": "重新授权后仍无法访问日历。请确保已在 Google Cloud 控制台项目中启用 Google Calendar API。访问 console.cloud.google.com → APIs & Services → 启用 \"Google Calendar API\"。",
  "Calendar access error": "日历访问出错",
  "Loading calendar...": "正在加载日历...",

  // CalendarToolbar
  "Toggle calendar list": "显示/隐藏日历列表",
  "day": "日",
  "week": "周",
  "month": "月",
  "January": "一月",
  "February": "二月",
  "March": "三月",
  "April": "四月",
  "May": "五月",
  "June": "六月",
  "July": "七月",
  "August": "八月",
  "September": "九月",
  "October": "十月",
  "November": "十一月",
  "December": "十二月",

  // CalendarReauthBanner
  "Calendar requires re-authorization": "日历需要重新授权",
  "Your account was connected before calendar permissions were added. Re-authorize to grant calendar access — your emails and data will not be affected.": "你的账户在添加日历权限之前已连接。请重新授权以授予日历访问权限——你的邮件和数据不会受到影响。",
  "Waiting for authorization...": "等待授权中...",
  "Re-authorize": "重新授权",
  "Re-authorization failed": "重新授权失败",

  // DayView / WeekView
  "{n}am": "上午{n}",
  "{n}pm": "下午{n}",
  "all-day": "全天",
  "Sun": "周日",
  "Mon": "周一",
  "Tue": "周二",
  "Wed": "周三",
  "Thu": "周四",
  "Fri": "周五",
  "Sat": "周六",

  // MonthView
  "+{count} more": "还有 {count} 个",

  // EventCard / event fallbacks
  "All day": "全天",
  "Event": "事件",
  "(No title)": "（无标题）",

  // EventCreateModal / EventDetailModal
  "Create Event": "新建事件",
  "Title": "标题",
  "Event title": "事件标题",
  " (Primary)": " (主日历)",
  "Start": "开始",
  "End": "结束",
  "Location": "地点",
  "Add location": "添加地点",
  "Description": "描述",
  "Add description": "添加描述",
  "Edit Event": "编辑事件",
  "Saving...": "保存中...",
  "Attendees": "参与者",
  "Delete this event?": "删除此事件？",
  "Deleting...": "删除中...",
  "Yes, delete": "是，删除",

  // CalendarList
  "Calendars": "日历",
};
