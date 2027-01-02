import "./loadout.css";
import { ARMORS } from "../shared/armor.ts";
import { cleanWantedSkins, skinFor, SKINNABLE, SKINS, type OwnedSkins, type SkinKey, type WantedSkins } from "../shared/skins.ts";
import { ARMOR_SLOT, choicesFor, cleanLoadout, WEAPONS, type Loadout } from "../shared/weapons.ts";

const STORAGE_KEY = "weblox.loadout";
const SKINS_KEY = "weblox.skins";
const NOTE = "전투 중에 바꾸면 다음 라운드부터 적용한다.";
const SLOT_NAMES = ["주무기", "보조무기", "근접", "도구", "방어구"] as const;

function stored<T>(key: string, clean: (value: unknown) => T): T {
  try { return clean(JSON.parse(localStorage.getItem(key) ?? "null")); } catch { return clean(null); }
}

type PictureOf = (slot: number, choice: number, skin: SkinKey | null) => string;

/** What a choice is called and what it is good for. */
const describe = (slot: number, choice: number): { label: string; role: string } => (slot === ARMOR_SLOT ? ARMORS : WEAPONS)[choice]!;

/** Equipment choice beside the menu: one thing per number key, and armour. Kept in this browser. Builds its own elements. */
export class LoadoutPanel {
  onChange: (loadout: Loadout) => void = () => {};
  onSkins: (wanted: WantedSkins) => void = () => {};
  private current = stored(STORAGE_KEY, cleanLoadout);
  private wanted = stored(SKINS_KEY, cleanWantedSkins);
  private owned: OwnedSkins = {};
  private readonly pictures = new Map<number, { image: HTMLImageElement; skin: SkinKey | null }>();
  private readonly skinRows: { slot: number; row: HTMLElement }[] = [];
  private readonly note = document.createElement("p");

  constructor(menu: HTMLElement, private readonly pictureOf: PictureOf, shelf: HTMLElement) {
    const panel = document.createElement("section");
    panel.className = "loadout";
    panel.setAttribute("aria-labelledby", "loadout-title");
    const title = document.createElement("h2");
    title.id = "loadout-title";
    title.textContent = "장비 고르기";
    this.note.textContent = NOTE;
    panel.append(title, shelf, ...SLOT_NAMES.map((name, slot) => this.group(name, slot)), this.note);
    menu.append(panel);
  }

  get loadout(): Loadout { return this.current; }
  get wantedSkins(): WantedSkins { return this.wanted; }

  /** Skins that the player's wallet allows, or null when nobody could tell. */
  setSkins(owned: OwnedSkins | null): void {
    this.owned = owned ?? {};
    this.note.textContent = owned ? NOTE : `${NOTE} 지금은 스킨 NFT를 확인할 수 없다.`;
    this.showSkins();
  }

  private showSkins(): void {
    for (const [arm, picture] of this.pictures) {
      const skin = skinFor(arm, this.owned, this.wanted);
      if (skin === picture.skin) { continue; }
      picture.image.src = this.pictureOf(WEAPONS[arm]!.slot, arm, skin);
      picture.skin = skin;
    }
    for (const { slot, row } of this.skinRows) { this.fillSkinRow(row, this.current[slot]!); }
  }

  /** One button for the normal look and one for every skin owned for the chosen weapon. Hidden when there are none. */
  private fillSkinRow(row: HTMLElement, arm: number): void {
    const mine = this.owned[arm] ?? [];
    row.hidden = mine.length === 0;
    row.setAttribute("aria-label", `${WEAPONS[arm]!.label} 스킨`);
    const worn = skinFor(arm, this.owned, this.wanted);
    row.replaceChildren(...[null, ...mine].map((skin) => {
      const label = SKINS.find((s) => s.key === skin)?.label ?? "기본";
      const button = Object.assign(document.createElement("button"), { type: "button", textContent: label, className: "quiet" });
      button.setAttribute("aria-pressed", String(skin === worn));
      button.onclick = () => this.wear(arm, skin, row);
      return button;
    }));
  }

  private wear(arm: number, skin: SkinKey | null, row: HTMLElement): void {
    this.wanted = { ...this.wanted, [arm]: skin };
    localStorage.setItem(SKINS_KEY, JSON.stringify(this.wanted));
    this.showSkins();
    // The buttons are new, so the keyboard would lose its place.
    row.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
    this.onSkins(this.wanted);
  }

  private group(name: string, slot: number): HTMLElement {
    const group = document.createElement("fieldset");
    const legend = document.createElement("legend");
    const role = document.createElement("span");
    const options = document.createElement("div");
    const update = () => { role.textContent = describe(slot, this.current[slot]!).role; };
    legend.append(Object.assign(document.createElement("b"), { textContent: slot === ARMOR_SLOT ? "+" : String(slot + 1) }), name, role);
    options.className = "arms-row";
    options.append(...choicesFor(slot).map((choice) => this.option(choice, slot, this.pictureOf(slot, choice, null), update)));
    update();
    group.append(legend, options);
    if (Object.values(SKINNABLE).some((arm) => WEAPONS[arm]!.slot === slot)) {
      const row = Object.assign(document.createElement("div"), { className: "skin-row", hidden: true });
      row.setAttribute("role", "group");
      this.skinRows.push({ slot, row });
      group.append(row);
    }
    return group;
  }

  private option(choice: number, slot: number, picture: string, update: () => void): HTMLElement {
    const label = document.createElement("label");
    const input = Object.assign(document.createElement("input"), {
      type: "radio", name: `slot-${slot}`, value: String(choice), checked: this.current[slot] === choice,
    });
    const image = Object.assign(document.createElement("img"), { src: picture, alt: "", width: 384, height: 176 });
    if (slot !== ARMOR_SLOT) { this.pictures.set(choice, { image, skin: null }); }
    input.onchange = () => {
      this.current = this.current.map((old, i) => (i === slot ? choice : old)) as unknown as Loadout;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.current));
      update();
      this.showSkins();
      this.onChange(this.current);
    };
    label.append(input, image, Object.assign(document.createElement("span"), { textContent: describe(slot, choice).label }));
    return label;
  }
}
