import "./shop.css";
import { SKINNABLE, SKINS, type OwnedSkins, type ShopResponse, type SkinKey, type SkinOffer } from "../shared/skins.ts";
import { Arm, WEAPONS } from "../shared/weapons.ts";
import { make } from "./dom.ts";

const price = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 6 });

/** The shop, opened from the menu. Every kind of goods gets its own section. Buying happens on the page of the reward server. */
export class ShopDialog {
  readonly button = make("button", "quiet", "상점");
  private readonly dialog = make("dialog", "shop");
  private readonly skins = make("ul");
  private readonly empty = make("p", "shop-empty");
  private readonly hint = make("p");
  private readonly pictures = new Map<string, string>();
  private shop: ShopResponse | null = null;
  private owned: OwnedSkins = {};
  private wallet: string | null = null;

  constructor(private readonly pictureOf: (arm: number, skin: SkinKey) => string, private readonly short: (address: string) => string) {
    const title = make("h2", "", "상점");
    title.id = "shop-title";
    this.dialog.setAttribute("aria-labelledby", title.id);
    const close = Object.assign(make("button", "quiet", "닫기"), { type: "button", onclick: () => this.dialog.close() });
    const head = make("header");
    head.append(title, close);
    const section = make("section");
    section.append(make("h3", "", "무기 스킨"), this.skins, this.empty, this.hint);
    this.dialog.append(head, section);
    // A click on the backdrop lands on the dialog itself.
    this.dialog.onclick = (e) => { if (e.target === this.dialog) { this.dialog.close(); } };
    this.button.type = "button";
    this.button.onclick = () => { this.draw(); this.dialog.showModal(); };
    document.body.append(this.dialog);
  }

  /** Null when the shop did not answer. */
  stock(shop: ShopResponse | null): void { this.shop = shop; this.redraw(); }
  setOwned(owned: OwnedSkins): void { this.owned = owned; this.redraw(); }
  setWallet(wallet: string | null): void { this.wallet = wallet; this.redraw(); }
  /** Closed during a match. */
  show(on: boolean): void { this.button.hidden = !on; if (!on) { this.dialog.close(); } }

  private redraw(): void { if (this.dialog.open) { this.draw(); } }
  private draw(): void {
    const offers = this.shop?.offers ?? [];
    this.skins.replaceChildren(...offers.map((offer) => this.item(offer)));
    this.empty.hidden = offers.length > 0;
    this.empty.textContent = this.shop ? "지금은 판매 중인 스킨이 없다." : "상점에 연결할 수 없다. 잠시 뒤 다시 연다.";
    this.hint.hidden = offers.length === 0;
    this.hint.textContent = this.wallet
      ? `게임에 연결된 월렛 ${this.short(this.wallet)}으로 사야 한다. 발행에는 몇 분 걸릴 수 있다. 산 스킨은 "장비 고르기"에서 장착한다.`
      : "먼저 로그인하고 월렛을 연결한 뒤, 그 월렛으로 사야 적용된다.";
    this.hint.title = this.wallet ?? "";
  }

  private item({ skin, arm, price: cost, soldOut }: SkinOffer): HTMLElement {
    const name = `${SKINS.find((s) => s.key === skin)!.label} ${arm === null ? "" : `${WEAPONS[arm]!.label} `}스킨`;
    const li = make("li");
    const image = Object.assign(make("img"), { src: this.picture(arm ?? Arm.RIFLE, skin), alt: "", width: 384, height: 176 });
    li.append(image, make("b", "", name), make("span", "", `${price.format(Number(cost))} CGC`));
    const arms = arm === null ? Object.values(SKINNABLE) : [arm];
    if (arms.every((a) => this.owned[a]?.includes(skin))) { li.append(make("em", "", "보유 중")); return li; }
    if (soldOut) { li.append(make("em", "", "품절")); return li; }
    const buy = Object.assign(make("a", "", "구매 ↗"), { href: this.shop!.url, target: "_blank", rel: "noopener noreferrer" });
    buy.setAttribute("aria-label", `${name} 구매, 새 창에서 메타노믹스 상점 열기`);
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
