// User-visible strings produced by src/services/** — OS notification
// titles/bodies and error messages that components surface to the user
// (components render err.message directly). The English source string is the
// key; non-React code wraps the string with the plain t() at the point where
// it is built (t() reads the current language at call time).
//
// Note: notification action titles t("Reply") / t("Archive") resolve from
// ./common.ts — they are not duplicated here.
export const services: Record<string, string> = {
  // --- OS notifications (services/notifications/notificationManager.ts) ---
  "(No subject)": "（无主题）",
  "{count} new emails": "{count} 封新邮件",
  "Follow up needed": "需要跟进",
  "Snoozed email returned": "延后的邮件已恢复",

  // --- Google OAuth sign-in errors (services/gmail/auth.ts) ---
  "Client Secret is not configured. Go to Settings → Google API to add it.":
    "未配置客户端密钥。请前往“设置”→ Google API 添加。",
  "OAuth state mismatch — possible CSRF attack. Please try again.":
    "OAuth 状态不匹配，可能存在 CSRF 攻击，请重试。",
  "Token exchange failed: {error}": "令牌交换失败：{error}",
  "Failed to fetch user info": "获取用户信息失败",

  // --- OAuth provider errors (services/oauth/oauthFlow.ts) ---
  "Invalid ID token format": "ID 令牌格式无效",
  "Provider {provider} has no user info endpoint": "提供商 {provider} 没有用户信息接口",
  "Failed to fetch user info: {error}": "获取用户信息失败：{error}",

  // --- Account re-authorization (services/gmail/tokenManager.ts) ---
  "Signed in as {email}, but expected {expected}. Please sign in with the correct account.":
    "已登录为 {email}，但应为 {expected}。请使用正确的账号登录。",
  "Google did not return a refresh token. Please revoke app access at https://myaccount.google.com/permissions and try again.":
    "Google 未返回刷新令牌。请在 https://myaccount.google.com/permissions 撤销应用授权后重试。",

  // --- AI errors (services/ai/aiService.ts, services/ai/providerManager.ts) ---
  "Invalid API key": "API 密钥无效",
  "Rate limited — please try again shortly": "请求频率受限，请稍后重试",
  "{provider} API key not configured": "{provider} API 密钥未配置",
  "Custom provider is not configured": "自定义 AI 服务商未配置（缺少 Base URL 或模型名称）",

  // --- CalDAV connection test (services/calendar/autoDiscovery.ts) ---
  "Connected — found 1 calendar": "已连接 — 找到 1 个日历",
  "Connected — found {count} calendars": "已连接 — 找到 {count} 个日历",
  "Connection failed": "连接失败",
  "Invalid server address. Please enter the full URL, e.g. https://caldav.example.com":
    "服务器地址无效，请填写完整 URL，例如 https://caldav.example.com",
};
