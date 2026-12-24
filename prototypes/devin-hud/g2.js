import {
  waitForEvenAppBridge,
  TextContainerProperty,
  TextContainerUpgrade,
  CreateStartUpPageContainer,
  OsEventTypeList,
} from "@evenrealities/even_hub_sdk";
import cards from "./cards.json";

const connected =
  (["127.0.0.1", "localhost"].includes(location.hostname) && location.port === "4186") ||
  (location.protocol === "https:" && new URLSearchParams(location.search).get("mode") === "preview");
const screen = document.querySelector("#card");
const target = { containerID: 1, containerName: "adams" };
let step = 0,
  busy = false,
  hud,
  current = "";

async function update(tap = false) {
  if (busy) return;
  busy = true;
  let text;
  try {
    if (connected) {
      const response = await fetch("/card", {
        method: tap ? "POST" : "GET",
        headers: { "X-Adams-HUD": "1" },
        signal: AbortSignal.timeout(4000),
      });
      if (!response.ok) throw new Error();
      text = await response.text();
    } else {
      if (tap) step = (step + 1) % cards.length;
      text = "DEMO / " + cards[step].join("\n");
    }
  } catch {
    text = "OFFLINE\nCheck PC bridge";
  }
  try {
    screen.textContent = text;
    if (hud && current !== text) {
      await hud.textContainerUpgrade(new TextContainerUpgrade({ ...target, content: text }));
      current = text;
    }
  } finally {
    busy = false;
  }
}

async function start() {
  await update();
  screen.onclick = () => update(true);
  if (connected) setInterval(() => update(), 5000);
  const bridge = await waitForEvenAppBridge();
  const container = new TextContainerProperty({
    ...target,
    xPosition: 0,
    yPosition: 0,
    width: 576,
    height: 288,
    paddingLength: 4,
    borderWidth: 0,
    borderColor: 5,
    content: screen.textContent,
    isEventCapture: 1,
  });
  const code = await bridge.createStartUpPageContainer(
    new CreateStartUpPageContainer({
      containerTotalNum: 1,
      textObject: [container],
    }),
  );
  if (code !== 0) throw new Error(`G2 startup failed: ${code}`);
  hud = bridge;
  bridge.onEvenHubEvent(({ sysEvent }) => {
    if (!sysEvent) return;
    const type = sysEvent.eventType ?? OsEventTypeList.CLICK_EVENT;
    if (type === OsEventTypeList.CLICK_EVENT) void update(true);
    if (type === OsEventTypeList.DOUBLE_CLICK_EVENT) void bridge.shutDownPageContainer(1);
  });
  await update();
}
start().catch((e) => console.warn("Even Hub unavailable:", e.message));
