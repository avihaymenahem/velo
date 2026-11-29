import { common } from "./common";
import { layout } from "./layout";
import { email } from "./email";
import { composer } from "./composer";
import { search } from "./search";
import { settings } from "./settings";
import { accounts } from "./accounts";
import { calendar } from "./calendar";
import { attachments } from "./attachments";
import { tasks } from "./tasks";
import { help } from "./help";
import { ui } from "./ui";
import { constants } from "./constants";
import { services } from "./services";
import { windows } from "./windows";
import { helpContent } from "./helpContent";

export const zhCN: Record<string, string> = {
  ...common,
  ...layout,
  ...email,
  ...composer,
  ...search,
  ...settings,
  ...accounts,
  ...calendar,
  ...attachments,
  ...tasks,
  ...help,
  ...ui,
  ...constants,
  ...services,
  ...windows,
  ...helpContent,
};
