import "./loadout.css";
import { armsFor, cleanLoadout, WEAPONS, type Loadout } from "../shared/weapons.ts";

const STORAGE_KEY = "weblox.loadout";
const SLOT_NAMES = ["주무기", "보조무기", "근접무기", "투척물"] as const;

function stored(): Loadout {
  try { return cleanLoadout(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null")); } catch { return cleanLoadout(null); }
}

/** Weapon choice beside the menu: one per number key. Kept in this browser. Builds its own elements. */
export class LoadoutPanel {
  onChange: (loadout: Loadout) => void = () => {};
  private current = stored();

  constructor(menu: HTMLElement, pictureOf: (arm: number) => string) {
    const panel = document.createElement("section");
    panel.className = "loadout";
    panel.setAttribute("aria-labelledby", "loadout-title");
    const title = document.createElement("h2");
    title.id = "loadout-title";
    title.textContent = "무기 고르기";
    const note = document.createElement("p");
    note.textContent = "전투 중에 바꾸면 다음 라운드부터 적용한다.";
    panel.append(title, ...SLOT_NAMES.map((name, slot) => this.group(name, slot, pictureOf)), note);
    menu.append(panel);
  }

  get loadout(): Loadout { return this.current; }

  private group(name: string, slot: number, pictureOf: (arm: number) => string): HTMLElement {
    const group = document.createElement("fieldset");
    const legend = document.createElement("legend");
    const role = document.createElement("span");
    const options = document.createElement("div");
    const describe = () => { role.textContent = WEAPONS[this.current[slot]!]!.role; };
    legend.append(Object.assign(document.createElement("b"), { textContent: String(slot + 1) }), name, role);
    options.className = "arms-row";
    options.append(...armsFor(slot).map((arm) => this.option(arm, slot, pictureOf(arm), describe)));
    describe();
    group.append(legend, options);
    return group;
  }

  private option(arm: number, slot: number, picture: string, describe: () => void): HTMLElement {
    const label = document.createElement("label");
    const input = Object.assign(document.createElement("input"), {
      type: "radio", name: `slot-${slot}`, value: String(arm), checked: this.current[slot] === arm,
    });
    const image = Object.assign(document.createElement("img"), { src: picture, alt: "", width: 384, height: 176 });
    input.onchange = () => {
      this.current = this.current.map((old, i) => (i === slot ? arm : old)) as unknown as Loadout;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.current));
      describe();
      this.onChange(this.current);
    };
    label.append(input, image, Object.assign(document.createElement("span"), { textContent: WEAPONS[arm]!.label }));
    return label;
  }
}
