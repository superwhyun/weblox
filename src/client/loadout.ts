import "./loadout.css";
import { ARMORS } from "../shared/armor.ts";
import { ARMOR_SLOT, choicesFor, cleanLoadout, WEAPONS, type Loadout } from "../shared/weapons.ts";

const STORAGE_KEY = "weblox.loadout";
const SLOT_NAMES = ["주무기", "보조무기", "근접", "도구", "방어구"] as const;

function stored(): Loadout {
  try { return cleanLoadout(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null")); } catch { return cleanLoadout(null); }
}

/** What a choice is called and what it is good for. */
const describe = (slot: number, choice: number): { label: string; role: string } => (slot === ARMOR_SLOT ? ARMORS : WEAPONS)[choice]!;

/** Equipment choice beside the menu: one thing per number key, and armour. Kept in this browser. Builds its own elements. */
export class LoadoutPanel {
  onChange: (loadout: Loadout) => void = () => {};
  private current = stored();

  constructor(menu: HTMLElement, pictureOf: (slot: number, choice: number) => string) {
    const panel = document.createElement("section");
    panel.className = "loadout";
    panel.setAttribute("aria-labelledby", "loadout-title");
    const title = document.createElement("h2");
    title.id = "loadout-title";
    title.textContent = "장비 고르기";
    const note = document.createElement("p");
    note.textContent = "전투 중에 바꾸면 다음 라운드부터 적용한다.";
    panel.append(title, ...SLOT_NAMES.map((name, slot) => this.group(name, slot, pictureOf)), note);
    menu.append(panel);
  }

  get loadout(): Loadout { return this.current; }

  private group(name: string, slot: number, pictureOf: (slot: number, choice: number) => string): HTMLElement {
    const group = document.createElement("fieldset");
    const legend = document.createElement("legend");
    const role = document.createElement("span");
    const options = document.createElement("div");
    const update = () => { role.textContent = describe(slot, this.current[slot]!).role; };
    legend.append(Object.assign(document.createElement("b"), { textContent: slot === ARMOR_SLOT ? "+" : String(slot + 1) }), name, role);
    options.className = "arms-row";
    options.append(...choicesFor(slot).map((choice) => this.option(choice, slot, pictureOf(slot, choice), update)));
    update();
    group.append(legend, options);
    return group;
  }

  private option(choice: number, slot: number, picture: string, update: () => void): HTMLElement {
    const label = document.createElement("label");
    const input = Object.assign(document.createElement("input"), {
      type: "radio", name: `slot-${slot}`, value: String(choice), checked: this.current[slot] === choice,
    });
    const image = Object.assign(document.createElement("img"), { src: picture, alt: "", width: 384, height: 176 });
    input.onchange = () => {
      this.current = this.current.map((old, i) => (i === slot ? choice : old)) as unknown as Loadout;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.current));
      update();
      this.onChange(this.current);
    };
    label.append(input, image, Object.assign(document.createElement("span"), { textContent: describe(slot, choice).label }));
    return label;
  }
}
