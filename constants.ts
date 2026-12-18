export const STATUSES = ["New", "In progress", "Waiting on client", "Ready for review", "On hold", "Done"] as const;
export const PRIORITIES = ["Urgent", "High", "Normal", "Low"] as const;
export const SITE_STATUSES = ["Live (maintenance)", "In build", "Redesign", "Migration", "Paused"] as const;
export const SOURCES = ["manual", "paste", "screenshot", "slack", "gmail", "gchat", "whatsapp"] as const;

export type Status = (typeof STATUSES)[number];
export type Priority = (typeof PRIORITIES)[number];
export type SiteStatus = (typeof SITE_STATUSES)[number];
export type Source = (typeof SOURCES)[number];

export const SOURCE_LABELS: Record<Source, string> = {
  manual: "Added by hand",
  paste: "Pasted",
  screenshot: "Screenshot",
  slack: "Slack",
  gmail: "Gmail",
  gchat: "Google Chat",
  whatsapp: "WhatsApp",
};

/** Turns a label like "Waiting on client" into a CSS class suffix: "waiting-on-client". */
export function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}
