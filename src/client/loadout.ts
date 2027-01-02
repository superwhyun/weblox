import "./loadout.css";
import { ARMORS } from "../shared/armor.ts";
import { cleanWantedSkin, ownedKinds, skinFor, SKINNABLE, SKINS, wornSkin, type OwnedSkins, type SkinKey, type WantedSkin } from "../shared/skins.ts";
import { Arm, ARMOR_SLOT, choicesFor, cleanLoadout, WEAPONS, type Loadout } from "../shared/weapons.ts";
import { make } from "./dom.ts";

const STORAGE_KEY = "weblox.loadout";
const SKIN_KEY = "weblox.skin";
const NORMAL = "none";
const NOTE = "전투 중에 바꾸면 다음 라운드부터 적용한다.";
const SLOT_NAMES = ["주무기", "보조무기", "근접", "도구", "방어구"] as const;

function stored<T>(key: string, clean: (value: unknown) => T): T {
  try { return clean(JSON.parse(localStorage.getItem(key) ?? "null")); } catch { return clean(null); }
}

/** Nothing stored means no pick was made, which is not the same as picking the normal look. */
const storedSkin = (): WantedSkin => {
  const value = localStorage.getItem(SKIN_KEY);
  return value === NORMAL ? null : cleanWantedSkin(value ?? undefined);
};

type PictureOf = (slot: number, choice: number, skin: SkinKey | null) => string;

/** What a choice is called and what it is good for. */
const describe = (slot: number, choice: number): { label: string; role: string } => (slot === ARMOR_SLOT ? ARMORS : WEAPONS)[choice]!;

/** Equipment choice beside the menu: one thing per number key, and armour. Kept in this browser. Builds its own elements. */
export class LoadoutPanel {
  onChange: (loadout: Loadout) => void = () => {};
  onSkin: (wanted: WantedSkin) => void = () => {};
  private current = stored(STORAGE_KEY, cleanLoadout);
  private wanted = storedSkin();
  private owned: OwnedSkins = {};
  private readonly pictures = new Map<number, { image: HTMLImageElement; skin: SkinKey | null }>();
  private readonly skins = make("fieldset", "skins");
  private readonly note = document.createElement("p");

  constructor(menu: HTMLElement, private readonly pictureOf: PictureOf) {
    const panel = document.createElement("section");
    panel.className = "loadout";
    panel.setAttribute("aria-labelledby", "loadout-title");
    const title = document.createElement("h2");
    title.id = "loadout-title";
    title.textContent = "장비 고르기";
    this.note.textContent = NOTE;
    this.skins.hidden = true;
    panel.append(title, ...SLOT_NAMES.map((name, slot) => this.group(name, slot)), this.skins, this.note);
    menu.append(panel);
  }

  get loadout(): Loadout { return this.current; }
  get wantedSkin(): WantedSkin { return this.wanted; }

  /** Skins that the player's wallet allows, or null when nobody could tell. */
  setSkins(owned: OwnedSkins | null): void {
    this.owned = owned ?? {};
    this.note.textContent = owned ? NOTE : `${NOTE} 지금은 스킨 NFT를 확인할 수 없다.`;
    this.showSkins();
    this.offerSkins();
  }

  private showSkins(): void {
    for (const [arm, picture] of this.pictures) {
      const skin = skinFor(arm, this.owned, this.wanted);
      if (skin === picture.skin) { continue; }
      picture.image.src = this.pictureOf(WEAPONS[arm]!.slot, arm, skin);
      picture.skin = skin;
    }
  }

  /** The normal look and every skin owned, one of which is worn by all weapons. Hidden when there is nothing to choose. */
  private offerSkins(): void {
    const kinds = ownedKinds(this.owned);
    this.skins.hidden = kinds.length === 0;
    const worn = wornSkin(this.owned, this.wanted);
    const fits = make("span");
    const update = (skin: SkinKey | null) => { fits.textContent = this.fits(skin); };
    const legend = make("legend", "", "스킨");
    legend.append(fits);
    update(worn);
    const options = make("div", "arms-row");
    options.append(...[null, ...kinds].map((skin) => {
      const input = Object.assign(make("input"), { type: "radio", name: "skin", value: skin ?? NORMAL, checked: skin === worn });
      input.onchange = () => { this.wear(skin); update(skin); };
      const label = make("label");
      label.append(input, this.image(this.pictureOf(WEAPONS[this.example(skin)]!.slot, this.example(skin), skin)),
        make("span", "", SKINS.find((s) => s.key === skin)?.label ?? "기본"));
      return label;
    }));
    this.skins.replaceChildren(legend, options);
  }

  private armsWith(skin: SkinKey): number[] { return Object.values(SKINNABLE).filter((arm) => this.owned[arm]?.includes(skin)); }
  /** The weapon that shows what a skin looks like. */
  private example(skin: SkinKey | null): number { return skin ? this.armsWith(skin)[0]! : Arm.RIFLE; }
  private fits(skin: SkinKey | null): string {
    const arms = skin ? this.armsWith(skin) : Object.values(SKINNABLE);
    return arms.length === Object.values(SKINNABLE).length ? "모든 무기에 적용" : `${arms.map((arm) => WEAPONS[arm]!.label).join(", ")}에만 적용`;
  }

  private wear(skin: SkinKey | null): void {
    this.wanted = skin;
    localStorage.setItem(SKIN_KEY, skin ?? NORMAL);
    this.showSkins();
    this.onSkin(skin);
  }

  private image(src: string): HTMLImageElement { return Object.assign(make("img"), { src, alt: "", width: 384, height: 176 }); }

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
    return group;
  }

  private option(choice: number, slot: number, picture: string, update: () => void): HTMLElement {
    const label = document.createElement("label");
    const input = Object.assign(document.createElement("input"), {
      type: "radio", name: `slot-${slot}`, value: String(choice), checked: this.current[slot] === choice,
    });
    const image = this.image(picture);
    if (slot !== ARMOR_SLOT) { this.pictures.set(choice, { image, skin: null }); }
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
