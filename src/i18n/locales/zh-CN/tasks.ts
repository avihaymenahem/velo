/**
 * Task components: TasksPage, TaskItem, TaskQuickAdd, TaskSidebar,
 * AiTaskExtractDialog. Group labels and shared keys (Title/Description/
 * None/…) may live in calendar.ts or common.ts.
 */
export const tasks: Record<string, string> = {
  // TasksPage
  "Search tasks...": "搜索任务...",
  "Active": "进行中",
  "Completed": "已完成",
  "All priorities": "全部优先级",
  "Urgent": "紧急",
  "High": "高",
  "Medium": "中",
  "Low": "低",
  "No grouping": "不分组",
  "Group by priority": "按优先级分组",
  "Group by due date": "按截止日期分组",
  "Group by tag": "按标签分组",
  "Complete": "完成",
  "No tasks": "暂无任务",
  "Add a task above or press 't' on any email thread": "在上方添加任务，或在任意邮件会话中按 't' 键",

  // Group labels (TasksPage / TaskItem)
  "No due date": "无截止日期",
  "Overdue": "已逾期",
  "This week": "本周",
  "Later": "以后",
  "Untagged": "未加标签",
  "{n}d overdue": "逾期 {n} 天",
  "{n}d": "{n} 天",

  // TaskQuickAdd
  "Add a task...": "添加任务...",

  // TaskSidebar
  "Open tasks page": "打开任务页面",
  "No tasks linked to this thread": "此会话没有关联任务",
  "Add task to this thread...": "为此会话添加任务...",

  // AiTaskExtractDialog
  "Create Task from Email": "从邮件创建任务",
  "Extracting task from email...": "正在从邮件提取任务...",
  "Failed to extract task": "提取任务失败",
  "Failed to create task": "创建任务失败",
  "Creating...": "创建中...",
  "Create Task": "创建任务",
  "Priority": "优先级",
  "Due date": "截止日期",
};
