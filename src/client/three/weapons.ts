import * as THREE from "three";
import type { SkinKey } from "../../shared/skins.ts";
import { Arm } from "../../shared/weapons.ts";
import { hammer, katana, launcherBody, launcherLoad, medkit, rocketModel, shield, shotgunBody, shotgunPump, smgBody, smgMagazine, smokeModel, sniperBody, sniperMagazine } from "./arsenal.ts";
import { applySkin, box, Workbench } from "./workbench.ts";

function rifleBody(ink: number): THREE.Group {
  const w = new Workbench(ink);
  w.slab("gunYellow", [[-10, 1], [-10, 5], [-7, 7], [22, 7], [26, 5], [26, 1]], 5.6, 0.9);
  w.slab("gunDark", [[-9, 1.4], [12, 1.4], [11, -2.4], [7, -3.6], [-6, -3.6], [-9, -1]], 4.6, 0.5);
  w.slab("gunDark", [[24, 6.4], [24, -1], [27, -2.6], [43, -1.6], [46, 1], [46, 5.4], [44, 6.4]], 5, 0.8, {}, [
    [[28, 0.4], [32, 0.6], [31, 2.6], [27.4, 2.6]], [[34, 0.7], [38, 0.9], [37, 2.8], [33.4, 2.7]], [[40, 1], [43.4, 1.3], [42.6, 3], [39.4, 2.9]],
  ]);
  w.slab("gunYellow", [[25.5, 7.4], [41, 7.2], [43, 5.6], [42, 4.3], [25.5, 4]], 5.9, 0.7);
  // Rail with teeth.
  w.slab("gunBlack", [[-7, 6.8], [40, 6.8], [39, 8], [-6, 8]], 2.6, 0.25);
  for (let f = -5; f < 39; f += 2.2) { w.slab("gunDark", [[f, 7.9], [f + 1.25, 7.9], [f + 1.1, 9], [f + 0.15, 9]], 3.1, 0.2, { outline: 1.1, crease: 0 }); }
  // Barrel and muzzle brake.
  w.tube("gunBlack", 46, 12, 3.2, 1.15, 10).tube("gunDark", 50, 2, 3.2, 1.7, 8).tube("gunDark", 56, 7, 3.2, 2, 8);
  for (const f of [57.6, 59.8]) { w.slab("gunBlack", box(f, f + 1.2, 2.5, 3.9), 4.3, 0.1, { outline: 1, crease: 0 }); }
  // Grip, trigger, and guard.
  w.slab("gunBlack", [[-5.5, -3], [1, -3], [-0.5, -7], [-1.6, -13], [-8, -13.4], [-7.4, -8]], 3.8, 0.9);
  w.slab("gunDark", [[1, -3.2], [10, -3.2], [9, -7.2], [2, -7.2]], 1.4, 0.25, {}, [[[2.4, -3.9], [8.6, -3.9], [8, -6.3], [3, -6.3]]]);
  w.slab("gunAccent", [[4.4, -3], [5.6, -3], [5, -5.8], [3.9, -6]], 0.9, 0.2, { outline: 1.4 });
  // Stock.
  w.slab("gunYellow", [[-9, 5.4], [-9, -0.4], [-15, -0.8], [-19, -4.6], [-32, -7.4], [-33, 5.4], [-29, 7]], 5.9, 1.2, {}, [[[-20, 0.6], [-27, 0.2], [-27.6, -3.2], [-22.4, -2.4]]]);
  w.slab("gunLight", [[-12.5, 7.3], [-30, 8.6], [-31, 6.6], [-29, 4.4], [-13, 4.4]], 6.5, 0.9);
  w.slab("gunDark", [[-32.4, 8], [-36, 7.4], [-37, 0], [-36, -8], [-32, -8.4]], 6.3, 0.7);
  // Ejection port, stripes, and bolts.
  w.slab("gunBlack", [[3, 2.6], [13, 2.6], [14, 3.6], [13, 5.6], [3, 5.6]], 5.9, 0.15, { outline: 1.4 });
  w.slab("gunDark", [[4.4, 3.2], [11.6, 3.2], [12, 3.8], [11.4, 5], [4.4, 5]], 6.1, 0.1, { outline: 0 });
  for (const f of [16, 18.8]) { w.slab("gunAccent", [[f, 2], [f + 1.6, 2], [f + 4.4, 6], [f + 2.8, 6]], 5.9, 0.1, { outline: 0, crease: 1 }); }
  w.bolts([[-6, 3], [-12, 1.6]], 2.95).bolts([[1, -0.6], [-4, -0.8], [8.6, -0.4]], 2.35);
  // Sights.
  w.slab("gunDark", [[1, 9], [13, 9], [12, 10.6], [2, 10.6]], 3.8, 0.4).ring("gunDark", 7.5, 13.2, 3.6, 2.8, 2.6, 6);
  w.slab("gunAccent", [[9.4, 10.4], [12, 10.4], [11.4, 11.8], [9.8, 11.8]], 2.4, 0.3, { outline: 1.4 });
  w.slab("gunDark", [[34, 9], [38, 9], [37.4, 10.4], [34.6, 10.4]], 2.4, 0.3);
  w.slab("gunAccent", [[35.4, 10.2], [36.6, 10.2], [36.3, 13], [35.7, 13]], 0.8, 0.12, { outline: 1.4 });
  return w.finish();
}

function rifleMagazine(ink: number): THREE.Group {
  const w = new Workbench(ink);
  w.slab("gunDark", [[10, -1.6], [17, -1.6], [18.4, -9], [21.6, -17], [14.6, -19.4], [11.4, -10]], 3.6, 0.6);
  for (let i = 0; i < 3; i++) {
    const y = -5.4 - i * 3.6;
    const f = 11.6 + i * i * 0.55 + i * 0.5;
    w.slab("gunBlack", [[f, y], [f + 5.6, y + 0.3], [f + 5.9, y - 0.7], [f + 0.3, y - 1]], 4, 0.15, { outline: 1, crease: 0 });
  }
  return w.slab("gunYellow", [[14, -18.6], [22.3, -16.2], [22.8, -18.2], [13.8, -20.8]], 4.4, 0.5).finish();
}

function pistolBody(ink: number): THREE.Group {
  const w = new Workbench(ink);
  w.slab("gunDark", [[-5, 2.6], [-5, 6], [-3.6, 7], [15, 7], [16.6, 5.8], [16.6, 2.6]], 3.6, 0.6);
  for (let i = 0; i < 4; i++) { w.slab("gunBlack", [[-3.8 + i * 1.3, 3.2], [-3.2 + i * 1.3, 3.2], [-2.6 + i * 1.3, 6.3], [-3.2 + i * 1.3, 6.3]], 3.8, 0.08, { outline: 0, crease: 0.9 }); }
  w.slab("gunBlack", box(4, 9.5, 4.6, 6.8), 3.8, 0.12, { outline: 1.2 });
  w.slab("gunAccent", [[-4.6, 2.8], [15.4, 2.8], [15.4, 0.2], [6, -0.2], [2.4, -1.4], [-4, -1]], 3.2, 0.5);
  w.slab("gunLight", [[7.5, 0.2], [14.6, 0.4], [14, -2.2], [8, -2.2]], 2.6, 0.4);
  w.slab("gunBlack", [[-4.4, -0.6], [2, -0.6], [0.8, -5], [-0.6, -11.4], [-7.4, -11.4], [-6.4, -5]], 3, 0.7);
  w.slab("gunAccent", [[-7.8, -11.2], [0, -11.2], [0.2, -12.6], [-7.8, -12.6]], 3.3, 0.35);
  w.slab("gunDark", [[1.6, -0.8], [8.4, -0.8], [7.6, -4.8], [2.2, -4.8]], 1.2, 0.2, {}, [[[2.8, -1.5], [7.2, -1.5], [6.7, -4], [3.2, -4]]]);
  w.tube("gunBlack", 15, 3, 4.9, 1, 10);
  w.slab("gunAccent", box(13.6, 15, 6.8, 8), 0.8, 0.12, { outline: 1.3 });
  for (const x of [-0.95, 0.95]) { w.slab("gunBlack", box(-3.8, -2.4, 6.8, 8), 0.9, 0.12, { outline: 1.3 }, [], x); }
  return w.finish();
}

function knife(ink: number): THREE.Group {
  const w = new Workbench(ink);
  w.slab("steel", [[3, -1.6], [3, 1.7], [22, 1.9], [27.5, -0.6], [24, -1.9]], 0.9, 0.3);
  w.slab("gunDark", [[5, 0.4], [18, 0.5], [17, 1.2], [5, 1.1]], 1, 0.05, { outline: 0, crease: 0.9 });
  w.slab("gunYellow", [[1.4, -3], [3.2, -2.7], [3.2, 2.8], [1.4, 2.5]], 2.6, 0.3);
  w.slab("gunBlack", [[1.6, 1.5], [1.6, -1.6], [-5, -2], [-11, -1.7], [-11, 1.4], [-5, 1.1]], 2.2, 0.6);
  for (let f = -9; f < 0; f += 2.4) { w.slab("gunAccent", [[f, -2], [f + 0.9, -2], [f + 1.4, 1.6], [f + 0.5, 1.6]], 2.5, 0.15, { outline: 0.9, crease: 0 }); }
  return w.slab("gunYellow", [[-11, -2], [-13, -1.6], [-13, 1.3], [-11, 1.7]], 2.6, 0.4).finish();
}

/** The body is an egg, so it reads at a glance as something that is not a gun. */
function grenadeModel(ink: number): THREE.Group {
  const w = new Workbench(ink);
  w.add(new THREE.SphereGeometry(4.6, 22, 16).scale(1, 1.18, 1), "grenade", { crease: 0 });
  w.add(new THREE.CylinderGeometry(4.75, 4.75, 1.5, 22).toNonIndexed(), "gunYellow", { outline: 1.2, crease: 0 });
  w.add(new THREE.CylinderGeometry(1.7, 2.1, 2.4, 10).toNonIndexed().translate(0, 6, 0), "gunDark");
  w.slab("steel", [[-0.8, 7.6], [1.6, 7.6], [5.2, 4.6], [5.9, 0], [5, 0], [4.3, 4], [1.2, 6.6], [-0.8, 6.6]], 1.5, 0.2);
  return w.add(new THREE.TorusGeometry(1.5, 0.28, 6, 14).translate(-2.6, 6.4, 0), "gunAccent", { outline: 1.3, crease: 0 }).finish();
}

/** Where the barrel ends, in metres from the weapon's origin. */
export const MUZZLE: Partial<Record<number, THREE.Vector3>> = {
  [Arm.RIFLE]: new THREE.Vector3(0, 0.032, -0.64),
  [Arm.PISTOL]: new THREE.Vector3(0, 0.049, -0.19),
  [Arm.SHOTGUN]: new THREE.Vector3(0, 0.046, -0.6),
  [Arm.SNIPER]: new THREE.Vector3(0, 0.036, -0.88),
  [Arm.LAUNCHER]: new THREE.Vector3(0, 0.06, -0.52),
  [Arm.SMG]: new THREE.Vector3(0, 0.042, -0.3),
};

/** `magazine` leaves the gun during a reload. `slide` moves back and forth after a shot. */
interface Parts { body: THREE.Group; magazine?: THREE.Group; slide?: THREE.Group; }
export interface Weapon { root: THREE.Group; magazine: THREE.Group | null; slide: THREE.Group | null; }

const BUILDERS: Record<number, (ink: number) => Parts> = {
  [Arm.RIFLE]: (ink) => ({ body: rifleBody(ink), magazine: rifleMagazine(ink) }),
  [Arm.PISTOL]: (ink) => ({ body: pistolBody(ink) }),
  [Arm.KNIFE]: (ink) => ({ body: knife(ink) }),
  [Arm.GRENADE]: (ink) => ({ body: grenadeModel(ink) }),
  [Arm.SHOTGUN]: (ink) => ({ body: shotgunBody(ink), slide: shotgunPump(ink) }),
  [Arm.SNIPER]: (ink) => ({ body: sniperBody(ink), magazine: sniperMagazine(ink) }),
  [Arm.LAUNCHER]: (ink) => ({ body: launcherBody(ink), magazine: launcherLoad(ink) }),
  [Arm.SMG]: (ink) => ({ body: smgBody(ink), magazine: smgMagazine(ink) }),
  [Arm.HAMMER]: (ink) => ({ body: hammer(ink) }),
  [Arm.SMOKE]: (ink) => ({ body: smokeModel(ink) }),
  [Arm.MEDKIT]: (ink) => ({ body: medkit(ink) }),
  [Arm.SHIELD]: (ink) => ({ body: shield(ink) }),
  [Arm.KATANA]: (ink) => ({ body: katana(ink) }),
};

/** Models are built once per line weight. Everyone holding one gets a cheap copy. */
const built = new Map<string, Parts>();

export function createWeapon(arm: number, ink = 1, skin: SkinKey | null = null): Weapon {
  const key = `${arm}/${ink}`;
  const parts = built.get(key) ?? BUILDERS[arm]!(ink);
  built.set(key, parts);
  const [body, magazine, slide] = [parts.body.clone(), parts.magazine?.clone() ?? null, parts.slide?.clone() ?? null];
  const root = new THREE.Group().add(body);
  if (magazine) { root.add(magazine); }
  if (slide) { root.add(slide); }
  if (skin) { applySkin(root, arm, skin); }
  return { root, magazine, slide };
}

/** What a thrown or launched weapon looks like in flight. */
export const flyingModel = (arm: number): THREE.Group => (arm === Arm.LAUNCHER ? rocketModel(0.7) : createWeapon(arm, 0.7).root);
