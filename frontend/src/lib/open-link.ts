import { browserOpenExternal } from "./browser-client";

export function openAppLink(url: string, _target: "default" = "default") {
  return browserOpenExternal(url);
}
