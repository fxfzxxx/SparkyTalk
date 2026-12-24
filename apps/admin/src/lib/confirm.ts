import { playExit } from "./motion";

/** In-app replacement for window.confirm(), which some browsers and embedded views block. */
export function askConfirm(message: string): Promise<boolean> {
  return new Promise((resolve) => {
    const dialog = document.createElement("dialog");
    dialog.className = "confirm";
    dialog.setAttribute("aria-label", "请确认");
    const text = document.createElement("p");
    text.textContent = message;
    const actions = document.createElement("div");
    actions.className = "actions";
    const button = (label: string, value: string, className: string) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      b.className = className;
      b.onclick = () => dialog.close(value);
      actions.append(b);
    };
    button("返回", "", "secondary");
    button("确定", "ok", "");
    dialog.append(text, actions);
    dialog.onclose = () => {
      playExit(dialog);
      dialog.remove();
      resolve(dialog.returnValue === "ok");
    };
    document.body.append(dialog);
    dialog.showModal(); // Esc closes with an empty value: not confirmed
  });
}
