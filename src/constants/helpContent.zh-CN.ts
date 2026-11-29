import type { HelpCard, HelpCategory, ContextualTip } from "./helpContent";
import {
  Mail,
  PenLine,
  Search,
  Tag,
  Clock,
  Sparkles,
  Newspaper,
  Bell,
  Shield,
  Calendar,
  Palette,
  UserCircle,
  BookOpen,
  Eye,
  Layout,
  Undo2,
  CalendarClock,
  Archive,
  FileSignature,
  FileText,
  Users,
  Save,
  Keyboard,
  Command,
  FolderSearch,
  Filter,
  Zap,
  Star,
  Trash2,
  MousePointer,
  GripVertical,
  BellRing,
  MessageSquare,
  Wand2,
  Brain,
  MailQuestion,
  MailMinus,
  Monitor,
  Sun,
  Type,
  Columns2,
  Globe,
  Minimize2,
  ExternalLink,
  AlertTriangle,
  CheckCircle,
  ImageOff,
  LinkIcon,
  MailPlus,
  Server,
  WifiOff,
  CheckSquare,
  ListTodo,
  Repeat,
  PenSquare,
  Printer,
  Code,
  RefreshCw,
  ListFilter,
  Paperclip,
  Tags,
  FolderInput,
} from "lucide-react";

// ---------- 简体中文帮助内容 ----------

export const HELP_CATEGORIES_ZH: HelpCategory[] = [
  {
    id: "getting-started",
    label: "入门",
    icon: BookOpen,
    cards: [
      {
        id: "add-account",
        icon: MailPlus,
        title: "添加电子邮件账户",
        summary: "连接 Gmail 或 IMAP/SMTP 账户，开始使用应用。",
        description:
          "点击侧边栏顶部的账户切换器即可添加账户。对于 Gmail，请使用您自己的 Google Cloud 凭据完成 OAuth 登录流程。对于其他服务商（Outlook、Yahoo、iCloud、Fastmail 等），请选择「添加 IMAP 账户」并输入您的邮箱地址和密码——常用服务商的服务器设置会自动发现。您可以添加多个任意类型的账户，并在它们之间即时切换。每个账户独立同步，拥有自己的收件箱、标签和设置。",
        tips: [
          { text: "账户切换器始终显示在侧边栏顶部。" },
          { text: "Gmail 账户使用 OAuth；IMAP 账户使用密码或应用专用密码。" },
          { text: "每个账户拥有自己的标签、过滤规则和同步状态。" },
          { text: "在「设置 → 账户」中移除账户或重新授权。" },
        ],
        relatedSettingsTab: "accounts",
      },
      {
        id: "initial-sync",
        icon: Clock,
        title: "初始同步",
        summary: "首次同步会下载您的邮件历史记录。",
        description:
          "添加新账户后，应用会执行初始同步，下载您最近一年的邮件（可配置）。这会构建一个本地数据库，用于快速离线搜索和浏览。根据收件箱大小，这可能需要几分钟。同步在后台运行时您可以正常使用应用——阅读、撰写和发送邮件都无需等待。初始同步完成后，应用会切换到增量同步（每 60 秒一次），仅获取新的变更。Gmail 使用 History API 进行增量同步；IMAP 使用基于 UID 的跟踪。",
        tips: [
          { text: "在「设置 → 账户」中更改同步时间范围（30 天到 1 年）。" },
          { text: "初始同步期间应用完全可用。" },
          { text: "首次同步完成后，增量同步每 60 秒运行一次。" },
          { text: "Gmail：如果同步历史过期（约 30 天离线），应用会自动回退到完整同步。" },
          { text: "IMAP：如果文件夹的 UIDVALIDITY 发生变化，应用会自动重新同步该文件夹。" },
        ],
        relatedSettingsTab: "accounts",
      },
      {
        id: "client-id-setup",
        icon: Globe,
        title: "Google Client ID 设置",
        summary: "设置您自己的 Google Cloud OAuth 凭据（仅限 Gmail）。",
        description:
          "此步骤仅 Gmail 账户需要。应用使用您自己的 Google Cloud 项目进行 OAuth 身份验证——这意味着您的凭据只保存在您的设备上，绝不会被共享。首次添加 Gmail 账户时，设置向导会引导您创建 Google Cloud 项目、启用 Gmail 和 Calendar API，并生成 OAuth Client ID。整个过程约需 5 分钟。应用使用 PKCE 身份验证，因此不需要客户端密钥。IMAP/SMTP 账户不需要 Client ID。",
        tips: [
          { text: "访问 console.cloud.google.com 创建您的项目。" },
          { text: "同时启用 Gmail API 和 Google Calendar API。" },
          { text: "创建 OAuth 凭据时选择「桌面应用」。" },
          { text: "您的 Client ID 仅本地存储——绝不会发送到外部服务器。" },
          { text: "稍后可在「设置 → 关于」中更新您的 Client ID。" },
          { text: "IMAP 账户完全跳过此步骤——不需要 Google Cloud 项目。" },
        ],
        relatedSettingsTab: "about",
      },
      {
        id: "imap-smtp-setup",
        icon: Server,
        title: "IMAP/SMTP 账户设置",
        summary: "通过 IMAP 和 SMTP 添加非 Gmail 电子邮件账户。",
        description:
          "要添加 IMAP/SMTP 账户，请点击账户切换器中的「添加 IMAP 账户」。设置向导分为四步：(1) 输入您的邮箱地址、显示名称以及密码或 OAuth2 凭据；(2) 配置 IMAP 服务器设置（主机、端口、安全方式）；(3) 配置 SMTP 服务器设置；(4) 测试连接。对于 Outlook、Yahoo、iCloud、Fastmail、Zoho、AOL 和 GMX 等常用服务商，输入邮箱地址后会自动发现服务器设置。Outlook/Hotmail 账户需要 OAuth2 身份验证（微软已禁用基本密码验证）。Yahoo 同时支持 OAuth2 和应用专用密码。您的凭据会先经过 AES-256-GCM 加密再存储到本地。",
        tips: [
          { text: "自动发现支持 Outlook、Yahoo、iCloud、Fastmail、Zoho、AOL 和 GMX。" },
          { text: "Outlook/Hotmail 需要 OAuth2——在 Azure 门户中注册应用以获取 Client ID。" },
          { text: "Yahoo 支持 OAuth2 或应用专用密码——推荐使用 OAuth2。" },
          { text: "使用 OAuth2 时，请在应用注册中将重定向 URI 设置为 http://localhost:17248。" },
          { text: "对于其他服务商，请查看邮箱服务商的帮助页面获取 IMAP/SMTP 设置。" },
          { text: "安全选项：SSL/TLS（最安全）、STARTTLS 或无。" },
          { text: "保存前会同时测试 IMAP 和 SMTP 连接。" },
          { text: "IMAP 文件夹会自动映射为侧边栏中的标签。" },
        ],
        relatedSettingsTab: "accounts",
      },
      {
        id: "outlook-setup",
        icon: Server,
        title: "Outlook 账户设置",
        summary: "连接 Outlook、Hotmail 或 Live 账户的分步指南。",
        description:
          "微软要求 Outlook/Hotmail/Live 账户使用 OAuth2——基本密码验证已被禁用。您需要在 Azure 门户中注册应用以获取 Client ID。具体步骤：(1) 加入 Microsoft 365 开发者计划（developer.microsoft.com/microsoft-365/dev-program）以获取免费的 Azure 租户——在目录之外创建应用的方式已被弃用。(2) 使用您的 M365 开发者账户（admin@yourname.onmicrosoft.com）登录 portal.azure.com，而不是您的个人 Outlook 账户。(3) 进入 Microsoft Entra ID → 应用注册 → 新注册。名称任意，将「受支持的账户类型」设为「任何组织目录中的账户和个人 Microsoft 账户」，并将重定向 URI 设为「移动和桌面应用」 → http://localhost:17248。(4) 在「概述」页面复制应用程序（客户端）ID。(5) 进入 API 权限 → 添加权限 → Microsoft Graph → 委托权限 → 添加：offline_access、email、openid、profile、User.Read。如果能在「我的组织使用的 API」下找到「Office 365 Exchange Online」，也可以从那里添加 IMAP.AccessAsUser.All 和 SMTP.Send。如果找不到，请通过清单 JSON 添加（参见提示）。(6) 进入「身份验证」（左侧边栏）→ 滚动到「高级设置」 → 将「允许公共客户端流」设为「是」 → 保存。(7) 在应用中选择「添加 IMAP 账户」，输入您的个人 Outlook 邮箱地址，粘贴 Client ID，客户端密钥留空，然后点击「使用 Microsoft 登录」。服务器设置会自动填入（IMAP：imap-mail.outlook.com:993 SSL，SMTP：smtp-mail.outlook.com:587 STARTTLS）。注意：新的 Outlook.com 账户可能需要最长 24 小时，微软才会激活其 IMAP/SMTP 访问。",
        tips: [
          { text: "加入 M365 开发者计划可获得免费的 Azure 租户用于注册应用。" },
          { text: "使用 M365 开发者账户登录 Azure 门户，而不是您的个人 Outlook 账户。" },
          { text: "平台类型必须为「移动和桌面应用」（不能是 Web 或 SPA）。" },
          { text: "重定向 URI 必须完全为：http://localhost:17248" },
          { text: "客户端密钥是可选的——桌面应用可留空（安全由 PKCE 处理）。" },
          { text: "在「身份验证 → 高级设置」中启用「允许公共客户端流」。" },
          { text: "如果 API 权限中没有出现「Office 365 Exchange Online」，请通过清单添加：添加 resourceAppId '00000002-0000-0ff1-ce00-000000000000'，IMAP 权限 ID 为 '5df07973-7d5d-46ed-f847-aeb6baeacb0b'，SMTP 权限 ID 为 '258f6531-ecdc-4944-8c5f-82fee32d369b'。" },
          { text: "仅适用于个人 Microsoft 账户（outlook.com、hotmail.com、live.com）。" },
          { text: "新账户可能需要最长 24 小时，微软才会启用其 IMAP/SMTP 访问。" },
          { text: "令牌会自动刷新——您无需再次登录。" },
        ],
        relatedSettingsTab: "accounts",
      },
    ],
  },
  {
    id: "reading-email",
    label: "阅读邮件",
    icon: Eye,
    cards: [
      {
        id: "thread-view",
        icon: Mail,
        title: "会话视图",
        summary: "按会话分组显示邮件。",
        description:
          "所有相关邮件会自动分组为会话。点击邮件列表中的会话即可打开并查看会话中的每一封邮件，最新邮件显示在最下方。每封邮件显示发件人、时间戳和完整的格式化内容。内联附件和图片直接显示在邮件正文中。您可以在会话中对任意一封邮件进行内联回复，无需打开完整的撰写器。",
        tips: [
          { text: "打开会话", shortcut: "o" },
          { text: "在会话之间导航", shortcut: "j / k" },
          { text: "返回列表", shortcut: "Escape" },
          { text: "从操作栏将会话弹出到独立窗口。" },
          { text: "内联回复让您无需离开会话即可回复特定邮件。" },
        ],
      },
      {
        id: "reading-pane",
        icon: Layout,
        title: "阅读窗格位置",
        summary: "选择右侧、底部或隐藏布局。",
        description:
          "阅读窗格在邮件列表旁显示所选会话的内容。您可以将其放在邮件列表右侧（最适合宽屏）、下方（适合窄屏），或完全隐藏（点击打开模式）。邮件列表的宽度也可调整——拖动分隔条即可改变大小。您的布局偏好会自动保存和恢复。",
        tips: [
          { text: "右侧窗格最适合宽度超过 1400px 的屏幕。" },
          { text: "底部窗格提供更多水平空间，便于阅读宽幅邮件。" },
          { text: "隐藏模式只显示邮件列表；点击会话即可全宽打开。" },
          { text: "拖动列表和窗格之间的分隔条可调整宽度。" },
        ],
        relatedSettingsTab: "general",
      },
      {
        id: "mark-as-read",
        icon: Eye,
        title: "标记为已读行为",
        summary: "控制邮件何时被标记为已读。",
        description:
          "选择打开会话时何时将其标记为已读：选中时立即标记、短暂延迟后标记（给您浏览的时间），或仅在手动标记时才标记。如果您将未读数用作待办指示，不希望只是扫一眼就被标记为已读，此设置会很有帮助。",
        tips: [
          { text: "「立即」会在您打开会话时马上标记为已读。" },
          { text: "「延迟后」会等待几秒钟再标记。" },
          { text: "「仅手动」从不自动标记——由您自己控制。" },
        ],
        relatedSettingsTab: "general",
      },
      {
        id: "read-filter",
        icon: ListFilter,
        title: "已读 / 未读过滤",
        summary: "过滤邮件列表，显示全部、未读或已读会话。",
        description:
          "使用邮件列表顶部的过滤下拉菜单来缩小显示范围。选择「全部」查看所有会话，「未读」专注于仍需处理的会话，或「已读」回顾已打开过的会话。过滤条件作用于当前查看的文件夹或标签。您的过滤偏好会跨会话保存和恢复。",
        tips: [
          { text: "过滤下拉菜单位于邮件列表顶部，紧挨着会话计数。" },
          { text: "选项：全部、未读、已读。" },
          { text: "与标签或智能文件夹结合可实现精确过滤。" },
          { text: "您的过滤偏好会在重启后保留。" },
        ],
        relatedSettingsTab: "general",
      },
      {
        id: "print-export",
        icon: Printer,
        title: "打印和导出会话",
        summary: "打印会话或将其导出为 .eml 文件。",
        description:
          "在操作栏中，您可以打印整个会话或将其导出为 .eml 文件。打印会生成一份干净、格式化的完整会话视图（包含邮件头和时间戳），然后打开系统打印对话框。导出则会将当前会话保存为标准的 RFC 2822 .eml 文件，可在任何邮件客户端中打开——适用于备份、法律记录或在应用外分享。",
        tips: [
          { text: "点击操作栏中的打印图标即可打印会话。" },
          { text: "点击操作栏中的下载图标即可导出为 .eml。" },
          { text: ".eml 格式是通用标准，任何邮件客户端都可读取。" },
          { text: "打印视图包含所有邮件、发件人和时间戳。" },
        ],
      },
      {
        id: "raw-message",
        icon: Code,
        title: "查看邮件原始源码",
        summary: "检查任何邮件的原始 MIME 源码。",
        description:
          "右键点击会话中的任意邮件并选择「查看源码」，即可查看完整的原始 MIME 源代码。其中显示所有邮件头（包括路由、身份验证和自定义邮件头）、原始邮件正文以及 MIME 结构。适用于排查送达问题、验证身份验证邮件头或了解邮件的构造方式。",
        tips: [
          { text: "右键点击邮件并选择「查看源码」。" },
          { text: "显示所有邮件头：From、To、Authentication-Results、DKIM 等。" },
          { text: "适用于排查送达或垃圾邮件过滤问题。" },
          { text: "原始视图在可滚动的模态框中打开。" },
        ],
      },
    ],
  },
  {
    id: "composing",
    label: "撰写与发送",
    icon: PenLine,
    cards: [
      {
        id: "new-email",
        icon: PenLine,
        title: "撰写新邮件",
        summary: "支持格式化和附件的富文本编辑器。",
        description:
          "撰写器使用由 TipTap 驱动的完整富文本编辑器。您可以在一处完成文本格式化（加粗、斜体、列表、链接、代码块）、添加文件附件、插入签名和选择模板。撰写器以面板形式在屏幕底部打开。通过自动补全添加收件人（按您发邮件的频率排序），设置主题，然后撰写您的邮件。",
        tips: [
          { text: "打开撰写器", shortcut: "c" },
          { text: "发送邮件", shortcut: "Ctrl+Enter" },
          { text: "收件人自动补全按联系频率排序。" },
          { text: "使用工具栏或 Markdown 风格的快捷方式进行格式化。" },
          { text: "按 Escape 关闭撰写器（草稿会自动保存）。" },
        ],
      },
      {
        id: "reply-forward",
        icon: MessageSquare,
        title: "回复、全部回复和转发",
        summary: "回复邮件或转发邮件。",
        description:
          "回复仅将您的回应发送给原始发件人。全部回复会包括会话中的所有人（收件人和抄送）。转发让您将邮件连同自己的附言发送给新的收件人。您可以在撰写设置中设置默认回复操作（回复或全部回复），这样按下回复快捷键时就会执行您期望的操作。内联回复功能还允许您直接在会话视图中回复特定邮件。",
        tips: [
          { text: "回复", shortcut: "r" },
          { text: "全部回复", shortcut: "a" },
          { text: "转发", shortcut: "f" },
          { text: "在设置中配置默认回复模式（回复或全部回复）。" },
          { text: "内联回复让您无需打开完整的撰写器即可回复。" },
        ],
        relatedSettingsTab: "composing",
      },
      {
        id: "undo-send",
        icon: Undo2,
        title: "撤销发送",
        summary: "短暂的时间窗口，可取消已发送的邮件。",
        description:
          "点击发送后，会弹出一条带有「撤销」按钮的浮动通知。在邮件真正送达之前点击该按钮即可取消发送。您可以设置此窗口的时长——从 5 到 30 秒。在撤销窗口期间，邮件仅在本地排队，尚未发送到 Gmail 服务器。窗口一旦过期，邮件即被发出且无法撤回。",
        tips: [
          { text: "在「设置 → 撰写」中设置撤销延迟（5-30 秒）。" },
          { text: "发送后，撤销浮动提示会出现在屏幕底部。" },
          { text: "在撤销窗口期间关闭应用仍会发送该邮件。" },
        ],
        relatedSettingsTab: "composing",
      },
      {
        id: "schedule-send",
        icon: CalendarClock,
        title: "定时发送",
        summary: "现在撰写，稍后在选定时间发送。",
        description:
          "撰写邮件并将其安排在特定日期和时间发送。这适用于在下班后、周末或不同时区撰写邮件而不立即发送。您可以从快速预设（明天上午、周一上午）中选择，或自定义日期和时间。定时发送的邮件在发出之前会显示在草稿箱中。您可以在发送时间之前取消或重新安排。",
        tips: [
          { text: "点击发送按钮旁边的下拉箭头进行定时发送。" },
          { text: "快速预设：明天上午（9 点）、明天下午（1 点）、周一上午。" },
          { text: "在「设置 → 撰写」中查看和管理定时发送的邮件。" },
          { text: "在发送之前可随时取消定时发送的邮件。" },
        ],
      },
      {
        id: "send-archive",
        icon: Archive,
        title: "发送并归档",
        summary: "回复后自动归档会话。",
        description:
          "启用后，发送回复会自动归档该会话——将其从收件箱中移除，但仍可在所有邮件中搜索到。这能保持收件箱整洁，默认将已回复的会话视为「已处理」。如果您需要该会话重新回到收件箱，随时可以取消归档。可以在撰写设置中开启或关闭此行为。",
        tips: [
          { text: "在「设置 → 撰写」中开启或关闭发送并归档。" },
          { text: "已归档的会话仍可在所有邮件中搜索到。" },
          { text: "如果有人回复，该会话会自动回到您的收件箱。" },
        ],
        relatedSettingsTab: "composing",
      },
      {
        id: "signatures",
        icon: FileSignature,
        title: "签名",
        summary: "创建和管理邮件签名。",
        description:
          "为不同场景创建多个签名——工作、个人、正式、随意。签名支持富文本格式（加粗、链接、图片）。将其中一个设为默认，即可在每次新撰写时自动插入，或从撰写器中的选择器选择其他签名。签名在设置中管理并本地保存。",
        tips: [
          { text: "在「设置 → 撰写」中创建签名。" },
          { text: "设置默认签名，自动插入到新邮件中。" },
          { text: "通过撰写器中的签名选择器切换签名。" },
          { text: "支持富文本：加粗、链接、图片等。" },
        ],
        relatedSettingsTab: "composing",
      },
      {
        id: "templates",
        icon: FileText,
        title: "模板",
        summary: "用于常见邮件的可复用正文文本。",
        description:
          "将常用的邮件正文保存为模板。撰写时，打开模板选择器，一键将模板内容插入编辑器。模板非常适合会议邀请、状态更新或客户回复等重复性邮件。您还可以为最常用的模板分配键盘快捷键，进一步加快访问速度。模板支持变量，可实现动态内容。",
        tips: [
          { text: "在「设置 → 撰写」中创建模板。" },
          { text: "通过撰写器工具栏中的模板选择器图标插入模板。" },
          { text: "为常用模板分配键盘快捷键。" },
          { text: "模板支持 {{name}} 之类的变量，可实现动态内容。" },
        ],
        relatedSettingsTab: "composing",
      },
      {
        id: "from-aliases",
        icon: Users,
        title: "别名发信",
        summary: "使用不同的电子邮件地址发信。",
        description:
          "如果您的 Gmail 账户配置了别名发信地址（例如工作别名或部门地址），撰写器中会出现一个「发件人」选择器，供您选择发信地址。添加账户时，别名会从 Gmail 的 send-as 设置同步。新撰写邮件时使用默认别名；回复时默认使用原始邮件的收件地址。别名发信目前仅 Gmail 账户支持。",
        tips: [
          { text: "别名会自动从您的 Gmail send-as 设置中获取。" },
          { text: "仅当账户拥有多个别名时才会显示发件人选择器。" },
          { text: "回复时默认使用邮件最初的收件地址。" },
          { text: "在 Gmail 账户设置中设置默认别名。" },
          { text: "别名发信目前仅适用于 Gmail 账户。" },
        ],
        relatedSettingsTab: "accounts",
      },
      {
        id: "draft-autosave",
        icon: Save,
        title: "草稿自动保存",
        summary: "草稿每 3 秒自动保存一次。",
        description:
          "撰写时，草稿每 3 秒自动保存一次。即使应用关闭、电脑重启或您离开当前页面，草稿也会保留。Gmail 账户的草稿可跨设备同步。IMAP 账户的草稿会保存到服务器的草稿文件夹。保存过程在后台静默完成——您永远无需手动保存。可在侧边栏的草稿文件夹中找到您的草稿。",
        tips: [
          { text: "撰写时草稿每 3 秒自动保存一次。" },
          { text: "Gmail 草稿跨设备同步；IMAP 草稿保存到服务器的草稿文件夹。" },
          { text: "放心离开——您的草稿已保存。" },
          { text: "在侧边栏的草稿文件夹中查找已保存的草稿。" },
        ],
      },
    ],
  },
  {
    id: "search-navigation",
    label: "搜索与导航",
    icon: Search,
    cards: [
      {
        id: "search-operators",
        icon: Search,
        title: "搜索运算符",
        summary: "Gmail 风格的运算符，用于细化搜索结果。",
        description:
          "搜索使用 Gmail 风格的运算符进行精确过滤。组合多个运算符即可精确找到所需内容。所有搜索都基于本地数据库的 FTS5 全文索引运行，因此结果即时呈现。运算符可自由组合——它们采用 AND 逻辑，每增加一个运算符都会进一步缩小结果范围。",
        tips: [
          { text: "from:jane——来自特定发件人的邮件" },
          { text: "to:team@——发送到特定地址的邮件" },
          { text: "subject:quarterly report——匹配邮件主题" },
          { text: "has:attachment——仅显示带附件的邮件" },
          { text: "is:unread / is:starred / is:read——按状态过滤" },
          { text: "before:2024-06-01 / after:2024-01-01——日期范围过滤" },
          { text: "label:work——按标签过滤" },
          { text: "自由组合：from:jane subject:report has:attachment after:2024-01-01" },
        ],
      },
      {
        id: "command-palette",
        icon: Command,
        title: "命令面板",
        summary: "键盘驱动的搜索、导航和操作。",
        description:
          "命令面板是应用中最快的操作方式。用快捷键打开它，输入即可搜索邮件、跳转到任意标签或文件夹、切换账户或执行操作。结果随输入实时更新。面板可同时搜索邮件内容、发件人姓名、主题、标签和文件夹——全部在一个输入框中完成。",
        tips: [
          { text: "打开命令面板", shortcut: "Ctrl+K" },
          { text: "也可用此键打开", shortcut: "/" },
          { text: "输入即可搜索邮件、标签、文件夹和操作。" },
          { text: "结果随输入即时更新。" },
          { text: "按 Enter 打开第一个结果，或使用方向键导航。" },
        ],
      },
      {
        id: "keyboard-shortcuts",
        icon: Keyboard,
        title: "键盘快捷键",
        summary: "无需鼠标即可导航和操作邮件。",
        description:
          "几乎每个操作都有对应的键盘快捷键，灵感来自 Superhuman 的键盘优先设计。当您在输入框、文本区域或富文本编辑器中输入时，快捷键会被禁用以避免冲突。应用支持两键序列（在 1 秒内按 g 再按另一个键）用于导航命令。所有快捷键都完全可自定义——可在设置中重新绑定任意按键。",
        tips: [
          { text: "查看所有快捷键", shortcut: "?" },
          { text: "导航：j/k（上/下）、o（打开）、Escape（返回）" },
          { text: "会话内：用上/下方向键在邮件之间导航" },
          { text: "操作：e（归档）、s（星标）、#（移入废纸篓）、r（回复）" },
          { text: "两键序列：g 然后 i（收件箱）、g 然后 s（已加星标）、g 然后 t（已发送）" },
          { text: "问询收件箱（AI）", shortcut: "i" },
          { text: "同步当前文件夹", shortcut: "F5" },
          { text: "在「设置 → 快捷键」中自定义所有快捷键。" },
          { text: "在文本输入框中快捷键会被禁用，以避免冲突。" },
        ],
        relatedSettingsTab: "shortcuts",
      },
    ],
  },
  {
    id: "organization",
    label: "整理",
    icon: Tag,
    cards: [
      {
        id: "labels",
        icon: Tag,
        title: "标签",
        summary: "用颜色标记的标签，整理您的邮件。",
        description:
          "标签的作用类似标记——为一个会话应用多个标签，即可从多个维度对其进行分类。创建带颜色的自定义标签，直观区分不同类别。标签显示在侧边栏中，便于快速过滤。您可以在侧边栏或设置中创建、编辑、重命名、更改颜色和删除标签。Gmail 账户的标签可跨设备同步。IMAP 账户的服务器文件夹会自动映射为侧边栏中的标签（如收件箱、已发送、草稿、废纸篓），自定义文件夹则显示为用户标签。",
        tips: [
          { text: "将会话拖放到侧边栏标签上即可应用该标签。" },
          { text: "右键点击侧边栏中的标签即可编辑或删除。" },
          { text: "点击侧边栏标签区域的 + 按钮即可创建标签。" },
          { text: "一个会话可以同时拥有多个标签。" },
          { text: "Gmail 标签跨设备同步；IMAP 文件夹自动映射为标签。" },
        ],
        relatedSettingsTab: "mail-rules",
      },
      {
        id: "smart-folders",
        icon: FolderSearch,
        title: "智能文件夹",
        summary: "保存的搜索条件，可作为动态文件夹使用。",
        description:
          "智能文件夹是保存的搜索查询，像普通文件夹一样显示在侧边栏中。它们动态显示与查询匹配的会话——新邮件到达时结果会自动更新。查询中可使用任意搜索运算符。动态日期令牌（如 __LAST_7_DAYS__ 或 __TODAY__）使结果始终相对于当前日期。与普通文件夹一样，智能文件夹也会显示未读计数徽标。",
        tips: [
          { text: "点击侧边栏智能文件夹区域的 + 按钮。" },
          { text: "使用搜索运算符：is:unread from:boss" },
          { text: "动态令牌：__LAST_7_DAYS__、__LAST_30_DAYS__、__TODAY__" },
          { text: "每个智能文件夹都会在侧边栏显示未读计数。" },
          { text: "在「设置 → 邮件规则」中编辑或删除智能文件夹。" },
        ],
        relatedSettingsTab: "mail-rules",
      },
      {
        id: "filters",
        icon: Filter,
        title: "过滤规则",
        summary: "按发件人、主题或内容自动整理新邮件。",
        description:
          "创建过滤规则，自动处理收到的邮件。设置条件（按发件人地址、主题或邮件内容匹配）并分配操作（应用标签、归档、移入废纸篓、加星标或标记为已读）。条件采用不区分大小写的子字符串匹配和 AND 逻辑——所有条件必须全部匹配。当多个过滤器匹配同一封邮件时，它们的操作会合并执行。过滤规则会在同步期间对每封新邮件自动运行。",
        tips: [
          { text: "在「设置 → 邮件规则」中创建过滤规则。" },
          { text: "条件：按发件人、主题或内容匹配（AND 逻辑）。" },
          { text: "操作：应用标签、归档、移入废纸篓、加星标、标记为已读。" },
          { text: "多个匹配的过滤规则会合并它们的操作。" },
          { text: "后台同步期间，过滤规则会对每封新邮件运行。" },
        ],
        relatedSettingsTab: "mail-rules",
      },
      {
        id: "smart-labels",
        icon: Tags,
        title: "智能标签",
        summary: "用自然语言描述即可实现 AI 自动打标签。",
        description:
          "用自然语言描述哪些邮件应获得某个标签——例如「求职申请和职业机会」——AI 会在每次同步期间自动为匹配的邮件打上标签。您还可以添加可选的传统条件（发件人、主题等），在 AI 处理之前进行即时确定性匹配。智能标签支持多标签分配，单个会话可同时匹配多条规则。使用「应用于现有邮件」按钮，可将标签回填到当前收件箱。",
        tips: [
          { text: "在「设置 → 邮件规则 → 智能标签」中创建智能标签。" },
          { text: "用自然语言描述该标签应匹配的邮件。" },
          { text: "可选：添加传统条件（发件人、主题），无需 AI 即可即时匹配。" },
          { text: "点击「应用于现有邮件」，为当前收件箱补打标签。" },
          { text: "同步期间，智能标签会对每封新邮件自动运行。" },
          { text: "需要已配置 AI 服务商（Claude、GPT 或 Gemini）。" },
        ],
        relatedSettingsTab: "mail-rules",
      },
      {
        id: "quick-steps",
        icon: Zap,
        title: "快捷操作",
        summary: "将多个操作串联为一键完成。",
        description:
          "快捷操作让您将多个操作打包为一组。例如，创建一个快捷操作，一键完成应用标签、归档会话并标记为已读。共有 18 种可用的操作类型，包括打标签、归档、移入废纸篓、加星标、标记已读/未读、回复、转发等。预设模板可帮助您快速上手，您也可以根据自己的工作流创建自定义操作。",
        tips: [
          { text: "从会话的操作栏中使用快捷操作。" },
          { text: "提供 18 种操作类型：打标签、归档、移入废纸篓、加星标、标记已读、回复、转发等。" },
          { text: "在「设置 → 邮件规则」中创建和管理快捷操作。" },
          { text: "预设模板可作为起步参考。" },
        ],
        relatedSettingsTab: "mail-rules",
      },
      {
        id: "star-pin-mute",
        icon: Star,
        title: "星标、置顶与静音",
        summary: "标记、优先或屏蔽会话。",
        description:
          "为会话加星标以标记待跟进——已加星标的会话在侧边栏中有专属视图。置顶会话可使其始终固定在邮件列表顶部，不受日期影响。静音会话可不再受其打扰——被静音的会话会自动归档，后续回复不会再出现在收件箱中，也不会触发通知。",
        tips: [
          { text: "加星标 / 取消星标", shortcut: "s" },
          { text: "置顶 / 取消置顶", shortcut: "p" },
          { text: "静音 / 取消静音", shortcut: "m" },
          { text: "已加星标的会话显示在侧边栏的已加星标视图中。" },
          { text: "置顶的会话无论日期如何都保持在列表顶部。" },
          { text: "被静音的会话会自动归档并抑制通知。" },
        ],
      },
      {
        id: "archive-trash",
        icon: Trash2,
        title: "归档与废纸篓",
        summary: "从收件箱移除或永久删除。",
        description:
          "归档会将当前会话从收件箱中移除，但保留在所有邮件中——仍然可以搜索和访问。移入废纸篓则会话移到废纸篓文件夹。删除已在废纸篓中的会话会将其从数据库中永久移除。这种两阶段删除可防止误永久删除。如果有人回复，已归档的会话会重新回到收件箱。",
        tips: [
          { text: "归档", shortcut: "e" },
          { text: "移入废纸篓", shortcut: "#" },
          { text: "也可使用 Delete 或 Backspace 键。" },
          { text: "从废纸篓中删除会永久移除该会话。" },
          { text: "有新回复时，已归档的会话会回到收件箱。" },
        ],
      },
      {
        id: "move-to-folder",
        icon: FolderInput,
        title: "移动到文件夹",
        summary: "快速将会话移动到任意文件夹或标签。",
        description:
          "按 V 打开可搜索的弹窗，选择目标文件夹或标签。输入即可过滤列表，使用方向键导航，按 Enter 移动会话。对于 Gmail，移动会添加目标标签并将当前会话从当前位置移除。对于 IMAP 账户，会话会被移动到服务器上的所选文件夹。支持多选——可一次移动多个会话。",
        tips: [
          { text: "打开移动对话框", shortcut: "v" },
          { text: "输入即可搜索和过滤目标位置。" },
          { text: "用方向键导航，用 Enter 确认选择。" },
          { text: "也可从操作栏和右键菜单中使用。" },
          { text: "支持多选会话进行批量移动。" },
        ],
      },
      {
        id: "multi-select",
        icon: MousePointer,
        title: "多选与批量操作",
        summary: "选择多个会话进行批量操作。",
        description:
          "点击会话可切换其选中状态。Shift+点击可选中从上一个选中会话到当前点击会话之间的范围。选中多个会话后，您执行的任何操作（归档、移入废纸篓、加星标、打标签等）都会同时作用于所有选中会话。键盘快捷键同样适用于选中的会话——按 e 归档所有选中会话，按 # 移入废纸篓等。",
        tips: [
          { text: "选中所有会话", shortcut: "Ctrl+A" },
          { text: "从当前位置开始选中范围", shortcut: "Ctrl+Shift+A" },
          { text: "点击可切换单个会话的选中状态。" },
          { text: "Shift+点击可选中一段范围内的会话。" },
          { text: "所有键盘操作（归档、废纸篓、星标）均适用于选中项。" },
          { text: "按 Escape 清除选中。" },
        ],
      },
      {
        id: "bulk-actions",
        icon: ListFilter,
        title: "批量操作栏",
        summary: "选中多个会话时会出现一个工具栏。",
        description:
          "选中两个或更多会话时，邮件列表顶部会出现批量操作栏。它为最常用的批量操作提供一键按钮：归档、删除、标记为垃圾邮件和清除选中。当您想在操作前直观确认选中内容时，这比使用键盘快捷键更快。操作栏还会显示当前选中的会话数量。",
        tips: [
          { text: "选中多个会话后，使用操作栏快速执行批量操作。" },
          { text: "可用操作：归档、删除、垃圾邮件、清除选中。" },
          { text: "操作栏会显示选中会话的数量。" },
          { text: "操作栏之外，键盘快捷键同样适用于选中项。" },
        ],
      },
      {
        id: "attachment-library",
        icon: Paperclip,
        title: "附件库",
        summary: "在一处浏览和搜索您的所有附件。",
        description:
          "附件库为您所有邮件中的全部附件提供可搜索、可过滤的视图。无需记住文件在哪封邮件中即可找到它们。按文件类型（图片、PDF、文档、表格、压缩包）、发件人、日期范围或文件大小进行过滤。可在网格和列表视图之间切换。内联预览图片和 PDF、下载文件，或直接跳转到原始邮件会话。",
        tips: [
          { text: "前往附件", shortcut: "g a" },
          { text: "从侧边栏导航（回形针图标）打开附件。" },
          { text: "按文件名、主题或发件人姓名搜索。" },
          { text: "按类型、发件人、日期范围或文件大小过滤。" },
          { text: "点击附件即可预览、下载或跳转到对应邮件。" },
          { text: "通过顶部的切换按钮在网格和列表视图之间切换。" },
        ],
      },
      {
        id: "drag-drop",
        icon: GripVertical,
        title: "拖放",
        summary: "将会话拖到侧边栏标签上即可应用。",
        description:
          "从邮件列表中抓住一个会话（或多个选中的会话），拖到侧边栏中的任意标签上即可应用该标签。悬停时放置目标会高亮显示。此操作适用于自定义标签以及废纸篓等系统文件夹。拖放多个选中的会话时会一次性全部打上标签。",
        tips: [
          { text: "点击并按住会话即可开始拖动。" },
          { text: "拖到侧边栏中的任意标签上即可应用。" },
          { text: "支持多选会话——全部都会打上标签。" },
          { text: "检测到有效放置时，侧边栏标签会高亮显示。" },
        ],
      },
    ],
  },
  {
    id: "productivity",
    label: "效率",
    icon: Clock,
    cards: [
      {
        id: "snooze",
        icon: Clock,
        title: "延后",
        summary: "暂时隐藏会话，稍后重新出现。",
        description:
          "延后会将会话从收件箱中移除，并在您选择的日期和时间将其带回。这样您可以推迟处理眼下无法处理的邮件，又不会跟丢它们。延后时间一到，会话就会像刚到达一样重新出现在收件箱中。已延后的会话显示在侧边栏的延后文件夹中。从技术上讲，延后会移除 INBOX 标签并添加 SNOOZED 标签。",
        tips: [
          { text: "点击会话操作栏中的延后图标。" },
          { text: "从预设（今天稍后、明天、下周）中选择，或自定义时间。" },
          { text: "在侧边栏的延后文件夹中查看所有已延后的会话。" },
          { text: "提前取消延后：打开会话并点击「取消延后」。" },
        ],
      },
      {
        id: "follow-up-reminders",
        icon: BellRing,
        title: "跟进提醒",
        summary: "未收到回复时获得提醒。",
        description:
          "发送重要邮件后，可设置跟进提醒。如果您选择的时间范围（例如 2 天、1 周）内无人回复，您会收到提醒您跟进的通知。只有会话没有新回复时才会触发提醒——如果有人在截止时间前回复，提醒会自动取消。跟进提醒每 60 秒在后台检查一次。",
        tips: [
          { text: "从会话操作栏设置跟进提醒。" },
          { text: "选择时间范围：1 天、2 天、1 周或自定义。" },
          { text: "截止时间前收到回复，提醒会自动取消。" },
          { text: "跟进时间到期时，您会收到桌面通知。" },
        ],
      },
      {
        id: "split-inbox",
        icon: Columns2,
        title: "收件箱分类",
        summary: "将收件箱划分为多个类别标签页。",
        description:
          "收件箱分类将收件箱划分为五个类别标签页：主要、更新、推广、社交和简报。每个标签页仅显示属于该类别的会话，让您专注于重要内容。新邮件会通过 AI（或基于规则的回退机制）自动分类。通过侧边栏收件箱旁边的图标可开关收件箱分类。分类模式关闭时，所有类别合并显示。",
        tips: [
          { text: "通过侧边栏收件箱旁边的分栏图标开关收件箱分类。" },
          { text: "类别：主要、更新、推广、社交、简报。" },
          { text: "同步期间 AI 会自动为新邮件分类。" },
          { text: "先运行基于规则的分类，其余由 AI 处理。" },
          { text: "可在设置中自动归档非主要类别。" },
        ],
        relatedSettingsTab: "general",
      },
      {
        id: "spam",
        icon: AlertTriangle,
        title: "垃圾邮件",
        summary: "举报垃圾邮件或找回正常邮件。",
        description:
          "将不需要的邮件标记为垃圾邮件，即可将其移入垃圾邮件文件夹。该操作会感知上下文：查看垃圾邮件文件夹时，按钮会变为「这不是垃圾邮件」，方便您找回被误判的正常邮件。Gmail 账户的垃圾邮件举报会与 Gmail 同步，帮助改进其垃圾邮件过滤器。IMAP 账户的邮件会被移动到服务器的垃圾邮件文件夹。",
        tips: [
          { text: "举报垃圾邮件 / 不是垃圾邮件", shortcut: "!" },
          { text: "在垃圾邮件文件夹中，该快捷键会将当前会话标记为不是垃圾邮件。" },
          { text: "Gmail 账户：垃圾邮件举报会逐渐改进 Gmail 的过滤器。" },
          { text: "IMAP 账户：邮件会被移动到服务器上的垃圾邮件文件夹。" },
        ],
      },
    ],
  },
  {
    id: "ai-features",
    label: "AI 功能",
    icon: Sparkles,
    cards: [
      {
        id: "ai-overview",
        icon: Brain,
        title: "AI 概览",
        summary: "选择您的 AI 服务商，使用您自己的密钥。",
        description:
          "应用支持三家 AI 服务商：Anthropic Claude、OpenAI GPT 和 Google Gemini。您使用自己的 API 密钥，这意味着您的邮件数据会直接发送到服务商的 API——不涉及任何中间人或第三方服务器。API 密钥安全地存储在您的本地数据库中。AI 功能包括会话摘要、智能回复、撰写辅助、文本转换和自然语言收件箱查询。您可以全局启用或禁用 AI 功能，并选择使用哪家服务商。",
        tips: [
          { text: "在「设置 → AI」中添加您的 API 密钥。" },
          { text: "支持的服务商：Claude、OpenAI 和 Gemini。" },
          {
            text: "在设置中为每个服务商选择要使用的模型（如 Claude Haiku 4.5、GPT-4o Mini、Gemini 2.5 Flash）。",
          },
          { text: "您的数据直接发送到服务商 API——没有中间人。" },
          { text: "API 密钥安全地存储在本地数据库中。" },
          { text: "AI 结果会本地缓存，以减少 API 调用。" },
          { text: "在设置中通过一个开关即可全局禁用 AI。" },
        ],
        relatedSettingsTab: "ai",
      },
      {
        id: "thread-summaries",
        icon: FileText,
        title: "会话摘要",
        summary: "AI 生成的长会话摘要。",
        description:
          "对于包含大量邮件的会话，点击摘要按钮即可获得 AI 生成的简明概览。摘要会提炼整个会话的要点、决策和待办事项，让您无需通读几十封邮件。摘要在本地缓存，因此 API 调用只需付费一次。对于您被抄送的会话或离开一段时间后需要补进度的会话尤其有用。",
        tips: [
          { text: "点击会话视图顶部的摘要图标。" },
          { text: "摘要会被缓存——再次查看即时呈现且免费。" },
          { text: "最适合包含 5 封以上邮件的长会话。" },
          { text: "提炼关键决策、待办事项和核心结论。" },
        ],
      },
      {
        id: "smart-replies",
        icon: MessageSquare,
        title: "智能回复",
        summary: "AI 建议的快速回复选项。",
        description:
          "查看会话时，AI 会分析最新一封邮件，并建议 2-3 个简短的回复选项——例如“听起来不错，谢谢！”“我确认一下再回复您。”或“我下周二有空。”点击建议即可将其插入回复编辑器，发送前可再行编辑。智能回复为快速、常规的回应节省时间。",
        tips: [
          { text: "智能回复建议显示在会话最后一封邮件的下方。" },
          { text: "点击建议即可将其插入回复编辑器。" },
          { text: "发送前请对建议进行编辑——它只是起点，不是定稿。" },
          { text: "建议会根据邮件内容感知上下文。" },
        ],
      },
      {
        id: "ai-compose",
        icon: Wand2,
        title: "AI 撰写与转换",
        summary: "借助 AI 起草邮件或改写文本。",
        description:
          "在撰写器中打开 AI 助手面板，获得邮件起草帮助。描述您想表达的内容，AI 即可生成草稿。您还可以选中已有文本并进行转换：调整语气（正式、随意、友好）、修正语法和拼写、翻译成其他语言、缩短或扩展文本，或简化复杂的表述。所有转换都在编辑器中就地完成。",
        tips: [
          { text: "通过撰写器工具栏中的闪光图标打开 AI 助手。" },
          { text: "描述您的邮件，AI 即可生成草稿。" },
          { text: "选中文本即可转换：语气、语法、翻译、缩短、扩展。" },
          { text: "转换会就地替换所选文本。" },
          { text: "发送前请审阅并编辑 AI 输出。" },
        ],
      },
      {
        id: "auto-drafts",
        icon: PenSquare,
        title: "AI 自动起草回复",
        summary: "回复编辑器会自动填入与您写作风格相符的 AI 生成草稿。",
        description:
          "点击回复或全部回复时，编辑器会自动填入与您写作风格相符的 AI 生成草稿。AI 通过分析您最近发送的 15 封邮件来学习您的风格——捕捉您的语气、问候方式、落款风格和惯用措辞。风格配置按账户缓存，分析只进行一次。草稿也按会话和回复模式缓存。您可以重新生成草稿、清除后从头撰写，或直接编辑。如果草稿加载前您已开始输入，自动填充会被取消，绝不会打断您。自动起草适用于回复和全部回复，不适用于转发。",
        tips: [
          { text: "在「设置 → AI → 自动起草回复」中开关自动起草。" },
          { text: "写作风格从您最近发送的 15 封邮件中学习。" },
          { text: "点击「重新生成」为同一会话获取新草稿。" },
          { text: "点击「清除」移除草稿，从头撰写。" },
          { text: "草稿加载前输入会取消自动填充。" },
          { text: "草稿会被缓存——重新打开同一回复即时呈现。" },
          { text: "在设置中点击「重新分析」可刷新您的写作风格配置。" },
        ],
        relatedSettingsTab: "ai",
      },
      {
        id: "ask-inbox",
        icon: MailQuestion,
        title: "问询收件箱",
        summary: "用自然语言询问有关邮件的问题。",
        description:
          "用自然语言询问有关收件箱的问题，即可获得 AI 驱动的回答。例如：“John 对第三季度截止日期说了什么？”“显示我上个月的所有收据”或“总结今天的未读邮件。”AI 会搜索您的本地邮件数据库，找到相关会话，并生成带有具体邮件引用的综合回答。",
        tips: [
          { text: "从搜索区域或命令面板打开问询收件箱。" },
          { text: "用自然语言提问——无需搜索运算符。" },
          { text: "示例：“Johnson 的交易进展如何？”" },
          { text: "AI 会搜索您的本地数据库查找相关邮件。" },
          { text: "回答中包含具体会话的引用，点击即可打开。" },
        ],
      },
    ],
  },
  {
    id: "newsletters",
    label: "简报与订阅",
    icon: Newspaper,
    cards: [
      {
        id: "newsletter-bundles",
        icon: Newspaper,
        title: "简报聚合",
        summary: "按发件人聚合简报并按计划送达。",
        description:
          "将同一发件人的简报聚合起来，按您选择的计划送达——每天、每周或特定日期。简报不再全天分散打扰您，而是被暂存并批量送达。每个聚合将该发件人的所有邮件归入侧边栏中的单个条目。您可以按发件人创建聚合，并为每个聚合设置不同的送达计划。",
        tips: [
          { text: "在「设置 → 联系人」中管理简报聚合。" },
          { text: "选择送达频率：每天、每周或特定日期。" },
          { text: "聚合的简报会暂存到下一个送达时间。" },
          { text: "每个发件人可拥有自己的送达计划。" },
        ],
        relatedSettingsTab: "people",
      },
      {
        id: "unsubscribe",
        icon: MailMinus,
        title: "退订",
        summary: "一键退订邮件列表。",
        description:
          "查看简报或营销邮件时，点击退订（或按 u）即可立即退订。应用会检测 List-Unsubscribe 邮件头，并在可用时使用 RFC 8058 一键 POST 方法自动完成退订，否则回退到 mailto: 退订方式。您的退订操作会被记录，方便您跟踪已退订的内容。",
        tips: [
          { text: "退订当前会话", shortcut: "u" },
          { text: "可用时使用 RFC 8058 一键退订。" },
          { text: "不支持一键退订时回退到 mailto: 退订。" },
          { text: "在「设置 → 联系人」中查看退订历史。" },
        ],
        relatedSettingsTab: "people",
      },
    ],
  },
  {
    id: "notifications-contacts",
    label: "通知与联系人",
    icon: Bell,
    cards: [
      {
        id: "notifications-vip",
        icon: Bell,
        title: "通知与 VIP 发件人",
        summary: "带智能过滤的桌面通知。",
        description:
          "新邮件到达时获得桌面通知。智能通知让您选择哪些收件箱类别触发通知（例如仅主要类别），减少更新和推广类别的干扰。添加 VIP 发件人，无论类别如何始终触发通知——适用于您的老板、重要客户或家人。被静音的会话从不触发通知。通知使用操作系统的原生通知系统。",
        tips: [
          { text: "在「设置 → 通知」中启用通知。" },
          { text: "智能通知：选择哪些类别触发提醒。" },
          { text: "添加无论类别如何始终通知的 VIP 发件人。" },
          { text: "被静音的会话从不触发通知。" },
          { text: "使用操作系统的原生通知系统（Windows、macOS、Linux）。" },
        ],
        relatedSettingsTab: "notifications",
      },
      {
        id: "contact-sidebar",
        icon: Users,
        title: "联系人侧边栏",
        summary: "查看联系人详情、历史记录和快捷操作。",
        description:
          "点击发件人姓名或头像即可打开联系人侧边栏。其中显示其头像（通过 Gravatar）、电子邮件地址、您的来往频率、首次联系时间、最近的会话、共享的附件以及快捷操作（撰写新邮件、复制地址）。侧边栏让您无需离开收件箱即可了解与您通信对象的背景信息。",
        tips: [
          { text: "点击任意发件人姓名或头像即可打开联系人侧边栏。" },
          { text: "显示头像、电子邮件、联系频率和首次联系日期。" },
          { text: "快捷操作：撰写新邮件、复制地址。" },
          { text: "浏览最近共享的会话和附件。" },
          { text: "为联系人添加备注，供自己参考。" },
        ],
        relatedSettingsTab: "people",
      },
    ],
  },
  {
    id: "security",
    label: "安全与隐私",
    icon: Shield,
    cards: [
      {
        id: "phishing-detection",
        icon: AlertTriangle,
        title: "钓鱼邮件检测",
        summary: "自动扫描邮件链接中的威胁。",
        description:
          "每封邮件的链接都会通过 10 条启发式规则扫描，检测常见的钓鱼模式：基于 IP 的 URL、同形异义字/punycode 攻击、可疑的顶级域名、URL 缩短服务、显示文本与实际 URL 不符、可疑的路径模式、品牌名仿冒、危险协议（javascript:、data:）、冒充公司的免费邮箱地址以及子域名欺骗。有风险的邮件会显示警告横幅。您可以调整灵敏度（低、默认、高），并将可信发件人加入白名单以抑制警告。",
        tips: [
          { text: "在设置中调整灵敏度（低 / 默认 / 高）。" },
          { text: "低：仅捕获明显威胁。高：更激进，可能出现误报。" },
          { text: "将可信发件人加入白名单，为其抑制警告。" },
          { text: "10 条启发式规则覆盖常见的钓鱼模式。" },
          { text: "警告横幅显示在有风险邮件的顶部。" },
          { text: "扫描结果会被缓存——每个链接只分析一次。" },
        ],
        relatedSettingsTab: "general",
      },
      {
        id: "auth-badges",
        icon: CheckCircle,
        title: "身份验证徽标（SPF/DKIM/DMARC）",
        summary: "查看发件人身份是否通过验证。",
        description:
          "每封邮件都会显示一个身份验证徽标，表明发件人是否通过 SPF（发件人 IP 验证）、DKIM（邮件签名）和 DMARC（对齐策略）检查。绿色徽标表示所有检查均已通过——邮件确实来自其声称的发件人。红色徽标表示检查未通过，可能意味着邮件被仿冒或伪造。橙色表示部分通过。此信息从邮件的 Authentication-Results 邮件头解析而来。",
        tips: [
          { text: "绿色徽标：所有身份验证检查均已通过。" },
          { text: "红色徽标：一项或多项检查未通过——可能存在仿冒。" },
          { text: "橙色徽标：部分通过——某些检查结果不确定。" },
          { text: "点击徽标可查看详细的 SPF、DKIM 和 DMARC 结果。" },
          { text: "身份验证数据来自邮件的邮件头。" },
        ],
      },
      {
        id: "remote-image-blocking",
        icon: ImageOff,
        title: "远程图片拦截",
        summary: "默认拦截追踪像素和远程图片。",
        description:
          "为保护您的隐私，远程图片（从外部服务器加载）默认被拦截。许多营销邮件使用不可见的追踪像素，在您打开邮件时通知发件人。图片被拦截时，您会看到图片位置的占位区域。您可以为特定发件人允许显示图片（加入白名单），或在设置中全局禁用拦截。已允许的发件人的图片在后续邮件中会自动加载。",
        tips: [
          { text: "为保护隐私，图片默认被拦截。" },
          { text: "在邮件上点击「显示图片」，为该发件人加载图片。" },
          { text: "已允许的发件人会被记住——下次图片自动加载。" },
          { text: "在「设置 → 通用」中全局禁用拦截。" },
          { text: "拦截会在您打开邮件时上报的追踪像素。" },
        ],
        relatedSettingsTab: "general",
      },
      {
        id: "link-confirmation",
        icon: LinkIcon,
        title: "链接确认",
        summary: "在浏览器中打开 URL 之前先预览。",
        description:
          "点击邮件中的链接时，确认对话框会在打开前显示实际的目标 URL。这可防止您意外访问用友好显示文本伪装 URL 的恶意网站。对话框会显示完整 URL，供您核验其是否合法。您可以选择继续、复制 URL 或取消。与钓鱼检测功能结合使用尤其有效。",
        tips: [
          { text: "每次点击链接都会显示包含实际 URL 的确认框。" },
          { text: "继续之前请核验域名是否合法。" },
          { text: "如有疑问，可复制 URL 以便仔细检查。" },
          { text: "与钓鱼检测协同工作，提供多层保护。" },
        ],
      },
    ],
  },
  {
    id: "calendar",
    label: "日历",
    icon: Calendar,
    cards: [
      {
        id: "calendar-integration",
        icon: Calendar,
        title: "Google 日历集成",
        summary: "在邮件旁边查看和管理您的日历。",
        description:
          "直接从侧边栏访问您的 Google 日历。在日、周、月视图之间切换。通过颜色编码的日历支持查看所有日程（如果您有多个 Google 日历）。直接在应用中创建新日程，无需切换到浏览器。日历使用与邮件相同的 Google 账户并自动刷新。使用工具栏控件在日期之间导航。",
        tips: [
          { text: "从侧边栏导航打开日历。" },
          { text: "通过工具栏在日、周、月视图之间切换。" },
          { text: "点击时间槽即可创建新日程。" },
          { text: "支持多个带颜色编码的 Google 日历。" },
          { text: "日历使用与邮件相同的 Google OAuth。" },
          { text: "日程会在后台自动刷新。" },
        ],
      },
    ],
  },
  {
    id: "tasks",
    label: "任务",
    icon: CheckSquare,
    cards: [
      {
        id: "task-manager",
        icon: ListTodo,
        title: "任务管理",
        summary: "完整的任务管理，支持优先级、截止日期和子任务。",
        description:
          "Velo 内置任务管理器，可从侧边栏访问，或通过先按 g 再按 k 的快捷键打开。创建带标题、描述、优先级（无、低、中、高、紧急）、截止日期和标签的任务。任务可拥有一级子任务，用于拆解复杂事项。拖动可重新排序任务，按状态或优先级过滤，并按优先级、截止日期或标签分组。已完成的任务可显示或隐藏。任务侧边栏面板显示与当前邮件会话关联的任务。",
        tips: [
          { text: "前往任务页面", shortcut: "g k" },
          { text: "从侧边栏的任务项打开任务。" },
          { text: "通过任务侧边栏底部的输入框快速添加任务。" },
          { text: "侧边栏徽标显示未完成的任务数量。" },
          { text: "按状态（全部、进行中、已完成）或优先级过滤任务。" },
          { text: "按优先级、截止日期或标签分组任务。" },
        ],
      },
      {
        id: "ai-task-extraction",
        icon: Sparkles,
        title: "AI 任务提取",
        summary: "按 t 用 AI 从当前邮件中提取任务。",
        description:
          "查看邮件会话时，按 t 即可让 AI 分析会话并提取可执行的任务。AI 会从邮件内容中识别任务标题、描述、建议的截止日期和优先级。对话框会显示提取的任务及可编辑的字段——创建前可调整标题、描述、优先级或截止日期。任务与邮件会话关联，您随时可以跳回原始上下文。也可从命令面板中使用「从邮件创建任务（AI）」。",
        tips: [
          { text: "从邮件提取任务", shortcut: "t" },
          { text: "也可在命令面板中使用（Ctrl+K → 「从邮件创建任务」）。" },
          { text: "创建任务前可编辑提取的字段。" },
          { text: "任务会链接回原始邮件会话。" },
          { text: "需要已配置 AI 服务商（Claude、GPT 或 Gemini）。" },
        ],
        relatedSettingsTab: "ai",
      },
      {
        id: "task-sidebar",
        icon: ListTodo,
        title: "任务侧边栏面板",
        summary: "查看和管理与当前会话关联的任务。",
        description:
          "从操作栏（ListTodo 图标）切换任务侧边栏面板，查看与当前邮件会话关联的任务。面板显示关联任务的状态、优先级和截止日期。您可以在面板中快速添加新任务、切换完成状态，或点击进入完整的任务页面。通过 AI 提取创建的任务会自动关联其来源会话。",
        tips: [
          { text: "通过操作栏按钮切换任务面板。" },
          { text: "通过面板底部的输入框快速添加任务。" },
          { text: "点击「查看所有任务」进入完整的任务页面。" },
          { text: "AI 提取的任务会自动关联到邮件。" },
        ],
      },
      {
        id: "recurring-tasks",
        icon: Repeat,
        title: "循环任务",
        summary: "按计划自动重复的任务。",
        description:
          "创建按计划循环的任务——每日、每周、每月或每年，间隔可配置。完成循环任务后，下一次出现会自动创建，截止日期按循环间隔顺延。这适用于定期回顾、每周报告、每月签到或任何重复性职责。设置了计划的任务会显示循环图标。",
        tips: [
          { text: "在创建或编辑任务时设置循环。" },
          { text: "选项：每日、每周、每月、每年，可设置间隔。" },
          { text: "完成循环任务会自动创建下一次出现。" },
          { text: "循环图标表示任务设置了计划。" },
        ],
      },
    ],
  },
  {
    id: "appearance",
    label: "外观与布局",
    icon: Palette,
    cards: [
      {
        id: "language",
        icon: Globe,
        title: "应用语言",
        summary: "使用英文或简体中文操作 Velo。",
        description:
          "选择界面语言：英文或简体中文。设置立即对整个应用生效——侧边栏、邮件列表、写邮件窗口、设置页和帮助页面同时切换，无需重启。你的选择会被保存，每次启动时自动恢复，独立弹出的会话窗口和写邮件窗口也会跟随该设置。",
        tips: [
          { text: "在「设置 → 通用 → 语言」中更改语言。" },
          { text: "切换即时生效——无需重启。" },
          { text: "弹出的会话窗口和写邮件窗口同样跟随语言设置。" },
          { text: "帮助页面每种语言均有完整翻译。" },
        ],
        relatedSettingsTab: "general",
      },
      {
        id: "theme",
        icon: Sun,
        title: "浅色与深色模式",
        summary: "在浅色、深色或跟随系统主题之间切换。",
        description:
          "在浅色模式、深色模式或跟随系统（与操作系统设置一致）之间选择。深色模式精心挑选了适合弱光环境舒适阅读的颜色，背景更深、文字更柔和。主题切换即时生效并在重启后保留。动画渐变背景也会随之调整——浅色模式使用蓝色/紫色/粉色，深色模式使用更深的蓝色和紫色。",
        tips: [
          { text: "在「设置 → 通用」中更改主题。" },
          { text: "「系统」会跟随操作系统的浅色/深色偏好。" },
          { text: "深色模式针对弱光环境优化。" },
          { text: "动画渐变背景会适应浅色/深色模式。" },
        ],
        relatedSettingsTab: "general",
      },
      {
        id: "accent-colors",
        icon: Palette,
        title: "强调色",
        summary: "8 种颜色预设，个性化您的应用。",
        description:
          "从 8 种强调色预设中选择，个性化应用的外观：靛蓝（默认）、玫瑰红、祖母绿、琥珀、天蓝、紫罗兰、橙色或石板灰。每种预设有独立的浅色和深色模式变体，并针对可读性进行了优化。强调色用于整个应用中的按钮、激活状态、链接、徽标和高亮。强调色独立于浅色/深色主题。",
        tips: [
          { text: "在「设置 → 通用」中更改强调色。" },
          { text: "8 种预设：靛蓝、玫瑰红、祖母绿、琥珀、天蓝、紫罗兰、橙色、石板灰。" },
          { text: "每种颜色都有优化的浅色和深色变体。" },
          { text: "强调色独立于浅色/深色主题。" },
        ],
        relatedSettingsTab: "general",
      },
      {
        id: "font-density",
        icon: Type,
        title: "字号与邮件密度",
        summary: "调整文字大小和列表间距。",
        description:
          "字体缩放调整整个应用的文字大小：小、默认、大或特大。邮件密度控制邮件列表的间距：紧凑（可见更多会话）、默认（均衡）或宽松（更多留白）。两项设置可组合使用——大字号搭配宽松密度便于无障碍阅读，小字号搭配紧凑密度可一次看到更多内容。",
        tips: [
          { text: "字号：小、默认、大、特大。" },
          { text: "密度选项：紧凑、默认、宽松。" },
          { text: "紧凑密度在邮件列表中显示更多会话。" },
          { text: "大字号 + 宽松密度非常适合无障碍阅读。" },
        ],
        relatedSettingsTab: "general",
      },
      {
        id: "layout-customization",
        icon: Columns2,
        title: "布局自定义",
        summary: "调整侧边栏、阅读窗格和列表宽度。",
        description:
          "自定义工作区布局：将侧边栏折叠为仅图标模式以获得更多屏幕空间，选择阅读窗格位置（右侧、底部或隐藏），拖动分隔条调整邮件列表宽度，以及开关联系人侧边栏。所有布局偏好都会自动保存并在启动时恢复。侧边栏开关也有键盘快捷键，便于快速访问。",
        tips: [
          { text: "切换侧边栏", shortcut: "Ctrl+Shift+E" },
          { text: "将侧边栏折叠为仅图标，获得更多屏幕空间。" },
          { text: "拖动列表/窗格分隔条可调整宽度。" },
          { text: "所有布局偏好会在重启后保留。" },
        ],
        relatedSettingsTab: "general",
      },
      {
        id: "sidebar-customization",
        icon: Layout,
        title: "侧边栏自定义",
        summary: "隐藏、显示和重新排序侧边栏导航项。",
        description:
          "控制侧边栏中显示哪些项目及其顺序。前往「设置 → 通用 → 侧边栏」，可切换任意导航项（已加星标、延后、已发送、草稿、废纸篓、垃圾邮件、所有邮件、任务、日历、附件）的可见性，并用上下箭头重新排序。您还可以完全隐藏智能文件夹和标签区域。收件箱始终显示，无法隐藏。使用「恢复默认设置」可还原原始布局。更改立即生效并在重启后保留。",
        tips: [
          { text: "隐藏不常用的项目，减少侧边栏杂乱。" },
          { text: "重新排序，将最常用的文件夹放在顶部。" },
          { text: "关闭智能文件夹或标签开关可隐藏这些区域。" },
          { text: "收件箱始终显示——无法隐藏。" },
          { text: "点击「恢复默认设置」还原原始顺序。" },
        ],
        relatedSettingsTab: "general",
      },
    ],
  },
  {
    id: "accounts-system",
    label: "账户与系统",
    icon: UserCircle,
    cards: [
      {
        id: "multi-account",
        icon: Users,
        title: "多账户",
        summary: "同时管理 Gmail 和 IMAP 账户。",
        description:
          "添加和管理多个电子邮件账户——可自由混用 Gmail（OAuth）和 IMAP/SMTP 账户。每个账户拥有自己的收件箱、标签、过滤规则和同步状态。使用侧边栏顶部的账户切换器在账户之间切换。当前账户的邮箱地址显示在主视图中。您可以在设置中添加、重新授权或移除账户。每个账户按各自的 60 秒周期独立同步。",
        tips: [
          { text: "点击侧边栏顶部的账户切换器即可切换。" },
          { text: "可混用 Gmail 和 IMAP 账户——它们并行工作。" },
          { text: "每个账户拥有独立的收件箱、标签和同步。" },
          { text: "在「设置 → 账户」中添加或移除账户。" },
          { text: "令牌过期时可重新为 Gmail 账户授权。" },
        ],
        relatedSettingsTab: "accounts",
      },
      {
        id: "system-tray",
        icon: Minimize2,
        title: "系统托盘与开机自启",
        summary: "最小化到托盘并随系统启动。",
        description:
          "关闭应用窗口时，它会最小化到系统托盘而不是退出——应用在后台保持运行，继续同步邮件并检查通知。点击托盘图标可再次显示窗口，右键点击可打开菜单（显示、检查邮件、退出）。启用开机自启后，电脑启动时会自动启动应用——它以最小化到托盘的方式启动，既准备就绪又不占用任务栏。",
        tips: [
          { text: "关闭窗口会最小化到托盘（不会退出）。" },
          { text: "右键点击托盘图标可：显示、检查邮件、退出。" },
          { text: "在「设置 → 通用」中启用开机自启。" },
          { text: "自启时以最小化方式启动——应用在后台随时可用。" },
          { text: "应用在托盘中会继续同步和通知。" },
        ],
        relatedSettingsTab: "general",
      },
      {
        id: "global-compose",
        icon: Monitor,
        title: "全局撰写快捷键",
        summary: "使用系统级快捷键随处开始撰写。",
        description:
          "注册一个系统级键盘快捷键，在电脑上的任何位置打开撰写窗口——即使应用已最小化到托盘或其他应用处于焦点状态。这样您无需切换窗口即可快速发出一封邮件。快捷键可在「设置 → 快捷键」中自定义。按下快捷键后，应用窗口会出现，撰写器已打开并准备就绪。",
        tips: [
          { text: "在「设置 → 快捷键」中设置全局撰写快捷键。" },
          { text: "即使应用最小化到托盘也能使用。" },
          { text: "按下快捷键后撰写窗口会立即打开。" },
          { text: "在任何应用中都有效——无需先切换到本应用。" },
        ],
        relatedSettingsTab: "shortcuts",
      },
      {
        id: "pop-out-windows",
        icon: ExternalLink,
        title: "弹出窗口",
        summary: "在独立窗口中打开会话。",
        description:
          "在独立的窗口中打开任意会话，便于并排阅读、参照或多任务处理。弹出窗口拥有自己的会话视图和完整功能——阅读、回复、转发和执行操作都无需返回主窗口。每个弹出窗口默认为 800x700 像素，可调整大小。多个会话可同时弹出。",
        tips: [
          { text: "点击会话操作栏中的弹出图标。" },
          { text: "弹出窗口功能完整——可阅读、回复和操作。" },
          { text: "多个会话可在各自独立的窗口中打开。" },
          { text: "弹出窗口独立于主应用窗口。" },
        ],
      },
      {
        id: "manual-sync",
        icon: RefreshCw,
        title: "手动同步",
        summary: "立即触发当前文件夹的同步。",
        description:
          "按 F5 立即同步当前文件夹或标签，无需等待下一个 60 秒的后台同步周期。当您正在等待一封邮件不想再等，或刚在其他客户端做过更改时，这很有用。对于 Gmail，这会获取新的历史变更；对于 IMAP，则会检查当前文件夹中的新 UID。",
        tips: [
          { text: "同步当前文件夹", shortcut: "F5" },
          { text: "后台同步每 60 秒自动运行。" },
          { text: "正在等待新邮件时，手动同步很有用。" },
        ],
      },
      {
        id: "offline-mode",
        icon: WifiOff,
        title: "离线模式",
        summary: "没有网络连接也能继续工作。",
        description:
          "即使离线，也可以归档、加星标、移入废纸篓、移动、打标签和撰写邮件。更改会在本地排队，连接恢复后自动同步。离线时屏幕顶部会显示横幅，侧边栏会显示待处理的操作数量。冗余操作（如加星标后又取消）会被自动压缩，只同步最终结果。",
        tips: [
          { text: "所有操作都支持离线——归档、星标、废纸篓、标签、撰写。" },
          { text: "重新连接后，待处理的更改会自动同步。" },
          { text: "在「设置 → 账户」中查看待处理和失败的操作。" },
          { text: "失败的操作可在设置中重试或清除。" },
        ],
        relatedSettingsTab: "accounts",
      },
    ],
  },
];

// ---------- 上下文提示 ----------

export const CONTEXTUAL_TIPS_ZH: Record<string, ContextualTip> = {
  "reading-pane": {
    title: "阅读窗格",
    body: "选择阅读窗格的显示位置——右侧、底部或隐藏。右侧最适合宽屏。",
    helpTopic: "reading-email",
  },
  "split-inbox": {
    title: "收件箱分类",
    body: "将收件箱划分为多个类别（主要、更新、推广、社交、简报），让您专注于最重要的内容。",
    helpTopic: "productivity",
  },
  "undo-send": {
    title: "撤销发送",
    body: "设置撤销已发送邮件的时间（秒数）。最长可选择 30 秒。",
    helpTopic: "composing",
  },
  "smart-notifications": {
    title: "智能通知",
    body: "只为您关心的类别接收通知。添加无论类别如何始终触发通知的 VIP 发件人。",
    helpTopic: "notifications-contacts",
  },
  "phishing-sensitivity": {
    title: "钓鱼检测灵敏度",
    body: "低仅捕获明显威胁。默认保持均衡。高更激进地标记，但可能出现误报。",
    helpTopic: "security",
  },
  "ai-provider": {
    title: "AI 服务商",
    body: "在 Claude、OpenAI 或 Gemini 之间选择。使用您自己的 API 密钥——您的数据直接发送到服务商，绝不经过中间人。",
    helpTopic: "ai-features",
  },
  "search-operators": {
    title: "搜索运算符",
    body: "使用 from:、to:、subject:、has:attachment、is:unread、before:、after: 和 label: 缩小搜索范围。",
    helpTopic: "search-navigation",
  },
  "filters": {
    title: "自动过滤规则",
    body: "同步期间过滤规则会对每封新邮件运行。条件采用 AND 逻辑，多个过滤器匹配时，它们的操作会合并。",
    helpTopic: "organization",
  },
  "smart-labels": {
    title: "智能标签",
    body: "用自然语言描述哪些邮件应获得标签。同步期间 AI 会自动为匹配的邮件打标签。可选条件可无需 AI 即时匹配。",
    helpTopic: "organization",
  },
};

// ---------- 辅助函数 ----------

/** 获取所有类别下的全部卡片（用于搜索） */
export function getAllCardsZh(): (HelpCard & { categoryId: string; categoryLabel: string })[] {
  return HELP_CATEGORIES_ZH.flatMap((cat) =>
    cat.cards.map((card) => ({
      ...card,
      categoryId: cat.id,
      categoryLabel: cat.label,
    })),
  );
}

/** 按 ID 查找类别 */
export function getCategoryByIdZh(id: string): HelpCategory | undefined {
  return HELP_CATEGORIES_ZH.find((cat) => cat.id === id);
}
