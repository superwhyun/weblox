import { SKINNABLE, SKINS, type OwnedSkins, type ShopResponse, type SkinKey, type SkinOffer } from "../shared/skins.ts";
import { Arm, WEAPONS } from "../shared/weapons.ts";
import { make } from "./dom.ts";

const price = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 6 });

/** Skins for sale, shown with what they look like. Buying happens on the page of the reward server. */
export class SkinShelf {
  readonly root = make("section", "shelf");
  private readonly list = make("ul");
  private readonly hint = make("p");
  private readonly pictures = new Map<string, string>();
  private shop: ShopResponse | null = null;
  private owned: OwnedSkins = {};
  private wallet: string | null = null;
  private open = true;

  constructor(private readonly pictureOf: (arm: number, skin: SkinKey) => string, private readonly short: (address: string) => string) {
    const title = make("h3", "", "스킨 상점");
    title.id = "shelf-title";
    this.root.setAttribute("aria-labelledby", title.id);
    this.root.append(title, this.list, this.hint);
    this.draw();
  }

  /** Without an answer from the shop there is nothing to sell, so the shelf disappears. */
  stock(shop: ShopResponse | null): void { this.shop = shop; this.draw(); }
  setOwned(owned: OwnedSkins): void { this.owned = owned; this.draw(); }
  setWallet(wallet: string | null): void { this.wallet = wallet; this.draw(); }
  /** Closed during a match. */
  show(on: boolean): void { this.open = on; this.draw(); }

  private draw(): void {
    const offers = this.shop?.offers ?? [];
    this.root.hidden = !this.open || offers.length === 0;
    if (this.root.hidden) { return; }
    this.list.replaceChildren(...offers.map((offer) => this.item(offer)));
    this.hint.textContent = this.wallet
      ? `게임에 연결된 월렛 ${this.short(this.wallet)}으로 사야 적용된다. 발행에는 몇 분 걸릴 수 있다.`
      : "먼저 로그인하고 월렛을 연결한 뒤, 그 월렛으로 사야 적용된다.";
    this.hint.title = this.wallet ?? "";
  }

  private item({ skin, arm, price: cost, soldOut }: SkinOffer): HTMLElement {
    const name = `${SKINS.find((s) => s.key === skin)!.label} ${arm === null ? "모든 무기" : WEAPONS[arm]!.label}`;
    const li = make("li");
    const image = Object.assign(make("img"), { src: this.picture(arm ?? Arm.RIFLE, skin), alt: "", width: 384, height: 176 });
    li.append(image, make("b", "", name), make("span", "", `${price.format(Number(cost))} CGC`));
    const arms = arm === null ? Object.values(SKINNABLE) : [arm];
    if (arms.every((a) => this.owned[a]?.includes(skin))) { li.append(make("em", "", "보유 중")); return li; }
    if (soldOut) { li.append(make("em", "", "품절")); return li; }
    const buy = Object.assign(make("a", "", "구매 ↗"), { href: this.shop!.url, target: "_blank", rel: "noopener noreferrer" });
    buy.setAttribute("aria-label", `${name} 스킨 구매, 새 창에서 메타노믹스 상점 열기`);
    li.append(buy);
    return li;
  }

  private picture(arm: number, skin: SkinKey): string {
    const key = `${arm}/${skin}`;
    const made = this.pictures.get(key) ?? this.pictureOf(arm, skin);
    this.pictures.set(key, made);
    return made;
  }
}
