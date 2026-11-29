/**
 * Account components: AddAccount (provider chooser), AddImapAccount,
 * AddCalDavAccount, AccountSwitcher, SetupClientId.
 */
export const accounts: Record<string, string> = {
  // AccountSwitcher
  "Accounts": "账户",
  "Add Account": "添加账户",
  "Add account": "添加账户",

  // AddAccount — provider chooser
  "Add Gmail Account": "添加 Gmail 账户",
  "Add IMAP/SMTP Account": "添加 IMAP/SMTP 账户",
  "Add CalDAV Calendar": "添加 CalDAV 日历",
  "Choose how you want to connect your email account.": "选择连接邮箱账户的方式。",
  "Google (Gmail)": "Google (Gmail)",
  "IMAP / SMTP": "IMAP / SMTP",
  "CalDAV (Calendar Only)": "CalDAV（仅日历）",
  "Connect via OAuth with full Gmail API support": "通过 OAuth 连接，完整支持 Gmail API",
  "Connect any email provider with manual server configuration": "通过手动服务器配置连接任意邮箱服务商",
  "Connect iCloud, Fastmail, Nextcloud, or any CalDAV calendar server":
    "连接 iCloud、Fastmail、Nextcloud 或任意 CalDAV 日历服务器",
  "Sign in with Google": "使用 Google 登录",
  "Sign in with your Google account to connect it to Velo.":
    "使用你的 Google 账户登录，将其连接到 Velo。",
  "Complete the sign-in in your browser, then return here.":
    "请在浏览器中完成登录，然后返回此处。",
  "Waiting for Google sign-in...": "等待 Google 登录...",

  // AddImapAccount
  "Authentication Method": "认证方式",
  "Email Address": "邮箱地址",
  "Your Name": "你的姓名",
  "Display Name (optional)": "显示名称（可选）",
  "Username (optional)": "用户名（可选）",
  "Leave blank to use your email address": "留空则使用你的邮箱地址",
  "Only needed if your login username differs from your email address.":
    "仅当登录用户名与邮箱地址不同时需要填写。",
  "Password": "密码",
  "Enter your email password or app password": "输入你的邮箱密码或应用密码",
  "If your provider requires it, use an app-specific password.":
    "如果你的服务商有此要求，请使用应用专用密码。",
  "Enable for local mail bridges like ProtonMail Bridge": "为 ProtonMail Bridge 等本地邮件桥接启用",
  "IMAP Connection": "IMAP 连接",
  "IMAP Server": "IMAP 服务器",
  "Port": "端口",
  "Security": "加密方式",
  "Accept self-signed certificates": "接受自签名证书",
  "SMTP Connection": "SMTP 连接",
  "SMTP Server": "SMTP 服务器",
  "SMTP Password": "SMTP 密码",
  "SMTP password": "SMTP 密码",
  "Use same password as IMAP": "使用与 IMAP 相同的密码",
  "Server settings have been auto-configured for your provider. You can adjust them if needed.":
    "已为你的服务商自动配置服务器设置，如有需要可自行调整。",
  "Test your connection settings before adding the account.":
    "添加账户前请先测试连接设置。",
  "Testing connection...": "正在测试连接...",
  "Adding...": "添加中...",
  "Connecting...": "连接中...",
  "Connected as": "已连接为",
  "Re-test Connection": "重新测试连接",
  "Please enter a Client ID first.": "请先输入客户端 ID。",
  "Unknown provider: {provider}": "未知服务商：{provider}",
  "Sign in with {provider}": "使用 {provider} 登录",
  "You need to register an app with {provider} to get a Client ID.":
    "你需要在 {provider} 注册一个应用才能获取客户端 ID。",
  "Register at the Azure Portal (App Registrations) with redirect URI":
    "在 Azure 门户（应用注册）中注册，并使用重定向 URI",
  "Register at the Yahoo Developer Network with redirect URI":
    "在 Yahoo 开发者网络注册，并使用重定向 URI",
  "{name} app Client ID": "{name} 应用的客户端 ID",
  "Client Secret (optional)": "客户端密钥（可选）",
  "Leave blank for public clients": "公共客户端请留空",

  // AddImapAccount — common provider quick pick & auth code hints
  "Common Providers": "常用服务商",
  "163 Enterprise Mail": "163 企业邮箱",
  "163 / 126 Mail": "163 / 126 邮箱",
  "QQ Mail": "QQ 邮箱",
  "Tencent Enterprise Mail": "腾讯企业邮箱",
  "Alibaba Enterprise Mail": "阿里企业邮箱",
  "This provider requires a client authorization code instead of your login password.":
    "该服务商要求使用客户端授权码，而不是登录密码。",
  "Log in at qiye.163.com, open Settings → Account & Security → Client Settings, and generate a client authorization code.":
    "登录 qiye.163.com，进入 设置 → 账户与安全 → 客户端设置，生成客户端授权码。",
  "Log in at mail.163.com, open Settings → POP3/SMTP/IMAP, enable the service, and generate an authorization code.":
    "登录 mail.163.com，进入 设置 → POP3/SMTP/IMAP，开启服务并生成授权码。",
  "Log in at mail.qq.com, open Settings → Account → POP3/IMAP/SMTP, and generate an authorization code.":
    "登录 mail.qq.com，进入 设置 → 账户 → POP3/IMAP/SMTP，生成授权码。",
  "Open webmail": "打开网页邮箱",
  "Your provider requires a client authorization code (not your login password). Generate one in the webmail client settings.":
    "你的服务商要求使用客户端授权码（不是登录密码）。请在网页邮箱的客户端设置中生成。",
  "IMAP/SMTP access is disabled for this account. Enable it in the webmail settings or ask your administrator.":
    "该账户未开启 IMAP/SMTP 协议权限。请在网页邮箱设置中开启，或联系管理员。",
  "Double-check that you entered the client authorization code, not your login password.":
    "请确认输入的是客户端授权码，而不是登录密码。",

  // ImapFetchRangeBanner
  "NetEase mailboxes only let email clients fetch the last 30 days of mail by default. To sync older messages, open the webmail settings and set the fetch range to All.":
    "网易邮箱默认仅允许客户端收取最近 30 天的邮件。要同步更早的邮件，请在网页邮箱设置中将收取范围改为「全部」。",
  "Dismiss": "关闭",

  // AddCalDavAccount
  "CalDAV Calendar Account": "CalDAV 日历账户",
  "Connect to iCloud, Fastmail, Nextcloud, or any CalDAV server":
    "连接 iCloud、Fastmail、Nextcloud 或任意 CalDAV 服务器",
  "App Password": "应用密码",
  "This provider requires an app-specific password. Generate one in your provider's security settings.":
    "该服务商要求使用应用专用密码。请在服务商的安全设置中生成一个。",
  "Detected: {provider}": "检测到：{provider}",
  "Found {count} calendars": "找到 {count} 个日历",
  "My Calendar": "我的日历",
  "Test & Connect": "测试并连接",
  "CalDAV account added!": "CalDAV 账户已添加！",
  "Failed to save account": "保存账户失败",
  "Your calendars will sync automatically.": "你的日历将自动同步。",

  // SetupClientId
  "Google API Setup": "Google API 设置",
  "To connect Gmail accounts, you need a Google Cloud OAuth Client ID.":
    "连接 Gmail 账户需要一个 Google Cloud OAuth 客户端 ID。",
  "Go to the": "前往",
  "Google Cloud Console": "Google Cloud 控制台",
  "Create a project (or use an existing one)": "创建项目（或使用现有项目）",
  "Enable the Gmail API": "启用 Gmail API",
  "Create OAuth 2.0 credentials (Web application type)":
    "创建 OAuth 2.0 凭据（Web 应用类型）",
  "Copy the Client ID and Client Secret below": "复制下方的客户端 ID 和客户端密钥",
  "as an authorized redirect URI": "并将其添加为授权重定向 URI",
  "Required for Web application credentials": "Web 应用凭据必填",
  "Paste your Client ID here...": "在此粘贴你的客户端 ID...",
  "Paste your Client Secret here...": "在此粘贴你的客户端密钥...",
  "Save & Continue": "保存并继续",
};
