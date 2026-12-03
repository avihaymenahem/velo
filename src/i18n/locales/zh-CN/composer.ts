/**
 * Composer components: Composer, AddressInput, EditorToolbar, AttachmentPicker,
 * ScheduleSendDialog, SignatureSelector, TemplatePicker, UndoSendToast,
 * AiAssistPanel, FromSelector.
 * Strings already covered by common.ts (Send, Subject, To/Cc/Bcc/From,
 * Reply/Reply All/Forward, New Message, Undo/Redo, Name, Save, ...) are not repeated here.
 */
export const composer: Record<string, string> = {
  // Composer window
  "Write your message...": "撰写邮件内容...",
  "Saving...": "保存中...",
  "Draft saved": "草稿已保存",
  "Drop files to attach": "拖放文件即可添加附件",
  "Collapse": "收起",
  "Expand": "展开",
  "Open in new window": "在新窗口中打开",
  "Cc / Bcc": "抄送 / 密送",
  "Sub": "主题",
  "No account": "无账户",
  "Discard": "放弃",
  "Schedule send": "定时发送",

  // AddressInput
  "Add recipients...": "添加收件人...",

  // EditorToolbar
  "Bold (Ctrl+B)": "加粗 (Ctrl+B)",
  "Italic (Ctrl+I)": "斜体 (Ctrl+I)",
  "Underline (Ctrl+U)": "下划线 (Ctrl+U)",
  "Strikethrough": "删除线",
  "• List": "• 列表",
  "1. List": "1. 列表",
  "Quote": "引用",
  "< > Code": "< > 代码",
  "— Rule": "— 分隔线",
  "Link": "链接",
  "Image": "图片",
  "Insert image": "插入图片",
  "AI Assist": "AI 助手",
  "Insert Link": "插入链接",
  "Insert": "插入",

  // AttachmentPicker
  "Attach files": "添加附件",
  "Attach": "添加附件",
  "{size} total": "共 {size}",

  // ScheduleSendDialog
  "Tomorrow morning": "明天上午",
  "Tomorrow afternoon": "明天下午",
  "Monday morning": "周一上午",
  "9:00 AM": "上午 9:00",
  "1:00 PM": "下午 1:00",
  "Schedule": "定时发送",

  // SignatureSelector
  "No signature": "无签名",

  // TemplatePicker
  "Templates": "模板",

  // UndoSendToast
  "Sending email...": "正在发送邮件...",

  // AiAssistPanel
  "AI generation failed": "AI 生成失败",
  "AI transform failed": "AI 转换失败",
  "Instructions for reply (optional)...": "回复要求（可选）...",
  "Describe what to write...": "描述要写的内容...",
  "Generate Reply": "生成回复",
  "Generate": "生成",
  "Transform:": "转换：",
  "Improve": "改进",
  "Shorter": "精简",
  "Formal": "正式",
};
