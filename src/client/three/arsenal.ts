import * as THREE from "three";
import { extrude } from "./geometry.ts";
import type { InkOptions } from "./InkBatch.ts";
import type { RampName } from "./palette.ts";
import { box, Workbench, type Point } from "./workbench.ts";

/** The weapons beyond the standard kit. Each has its own colours and outline, so it can be told apart at a glance. */

/** Pistol grip, trigger, and guard, which most long guns share. */
const handle = (w: Workbench): Workbench => w
  .slab("gunBlack", [[-5.5, -2], [1, -2], [-0.5, -7], [-1.6, -13], [-8, -13.4], [-7.4, -8]], 3.8, 0.9)
  .slab("gunDark", [[1, -2.2], [10, -2.2], [9, -7], [2, -7]], 1.4, 0.25, {}, [[[2.4, -3], [8.6, -3], [8, -6.1], [3, -6.1]]])
  .slab("gunAccent", [[4.4, -2], [5.6, -2], [5, -5.6], [3.9, -5.8]], 0.9, 0.2, { outline: 1.4 });

/** Wood and two thick barrels: short, heavy, old-fashioned. */
export function shotgunBody(ink: number): THREE.Group {
  const w = handle(new Workbench(ink));
  w.slab("gunDark", [[-9, -2], [-9, 5], [-6, 7.4], [16, 7.4], [19, 5.6], [19, -2]], 5.6, 0.9);
  w.tube("gunBlack", 18, 42, 4.8, 2.1, 12).tube("gunDark", 18, 34, 0.9, 1.7, 12);
  w.tube("gunYellow", 54, 3.4, 4.8, 2.6, 12).tube("gunDark", 50.6, 2, 0.9, 2.1, 10);
  w.slab("gunDark", box(47, 49.5, -0.6, 6.6), 3.4, 0.4);
  // Stock.
  w.slab("trunk", [[-8, 5], [-8, -1.4], [-14, -2.4], [-20, -6.4], [-34, -9.6], [-35, 3.6], [-18, 4.6]], 5.2, 1.3);
  w.slab("gunBlack", [[-34, 4.2], [-37, 4], [-37, -10], [-33.4, -10.2]], 5.6, 0.7);
  // Loading port, spare shells on the side, and a bead to aim with.
  w.slab("gunBlack", [[5, 2.4], [15, 2.4], [15.6, 3.6], [15, 5.4], [5, 5.4]], 5.9, 0.15, { outline: 1.4 });
  for (let i = 0; i < 4; i++) {
    const f = -6.5 + i * 2.7;
    w.slab("gunAccent", box(f, f + 2, 0.4, 4.6), 7.4, 0.5, { outline: 1.6 });
    w.slab("gunLight", box(f, f + 2, -0.9, 0.5), 7.5, 0.3, { outline: 1.2 });
  }
  return w.slab("gunAccent", box(55, 56.6, 7.2, 8.8), 1.2, 0.2, { outline: 1.4 }).finish();
}

export function shotgunPump(ink: number): THREE.Group {
  const w = new Workbench(ink);
  w.slab("trunk", [[25, -2], [24, 1], [25, 3], [41, 3], [42.4, 1], [41, -2]], 6, 1.2);
  for (let f = 27; f < 40; f += 2.6) { w.slab("gunBlack", box(f, f + 0.9, -1.4, 2.2), 6.3, 0.15, { outline: 0, crease: 0.9 }); }
  return w.finish();
}

/** White and blue, very long, with a big scope on top. */
export function sniperBody(ink: number): THREE.Group {
  const w = handle(new Workbench(ink));
  w.slab("white", [[-10, -2], [-10, 5], [-7, 6.8], [24, 6.8], [30, 5.4], [44, 5], [44, 0.6], [28, -1.6]], 5.2, 0.9);
  w.slab("blue", [[12, -0.6], [28, -0.4], [34, 1.6], [30, 3], [12, 2]], 5.5, 0.3, { outline: 1.4 });
  w.tube("gunDark", 44, 36, 3.6, 1.15, 10).tube("gunBlack", 78, 9, 3.6, 2.1, 8);
  for (const f of [79.6, 82.4]) { w.slab("gunDark", box(f, f + 1.4, 2.8, 4.4), 4.5, 0.1, { outline: 1, crease: 0 }); }
  // Stock with a thumb hole and a cheek rest.
  w.slab("white", [[-9, 5], [-9, -1.6], [-16, -3.6], [-22, -7.6], [-37, -9], [-38, 4.6], [-20, 5.6]], 5, 1.1, {}, [[[-18, 1.4], [-26, 1], [-27, -3.6], [-21, -3.4]]]);
  w.slab("blue", [[-16, 5], [-34, 4.4], [-33, 7.6], [-18, 7.8]], 4.2, 0.8);
  w.slab("gunDark", [[-37.4, 5.2], [-40.4, 4.8], [-40.4, -9.8], [-36.6, -10]], 5.4, 0.7);
  // Scope on two mounts.
  for (const f of [-1, 14]) { w.slab("gunDark", box(f, f + 3, 6.4, 10.4), 3, 0.3); }
  w.tube("gunBlack", -4, 24, 12, 2.2, 14).tube("gunDark", -8, 5, 12, 2.9, 14).tube("gunDark", 19, 7, 12, 3.5, 14);
  w.tube("blue", 25.6, 0.9, 12, 2.9, 14, { outline: 0, crease: 0 });
  w.slab("gunBlack", box(6, 9, 13.6, 16), 2.4, 0.4);
  // Bolt handle on the right.
  w.add(new THREE.CylinderGeometry(0.7, 0.7, 5, 8).toNonIndexed().rotateZ(Math.PI / 2).translate(4.6, 3.6, -2), "steel", { outline: 1.6, crease: 0 });
  return w.add(new THREE.SphereGeometry(1.5, 12, 10).translate(7.4, 3.4, -2), "gunBlack", { outline: 1.6, crease: 0 }).finish();
}

export const sniperMagazine = (ink: number): THREE.Group => new Workbench(ink)
  .slab("gunDark", [[11, -1], [20, -1], [20.6, -7], [12, -7.8]], 3.8, 0.5)
  .slab("blue", [[11.6, -7], [21, -6.2], [21.2, -8], [11.6, -8.8]], 4.3, 0.4).finish();

/** A fat green tube that rests on the shoulder. */
export function launcherBody(ink: number): THREE.Group {
  const w = handle(new Workbench(ink));
  w.tube("grenade", -28, 66, 6, 4.9, 16);
  w.tube("gunYellow", 32, 3, 6, 5.5, 16).tube("gunYellow", -10, 3, 6, 5.5, 16);
  w.ring("gunDark", 40, 6, 6.4, 4.2, 5, 16).ring("gunDark", -29, 6, 6.6, 4, 4, 16);
  w.slab("gunDark", [[-7, 2], [13, 2], [11, -2.6], [-6, -2.6]], 4, 0.5);
  // Front grip.
  w.slab("gunDark", box(21, 29, -1, 2), 3.6, 0.4).slab("gunBlack", [[22, -0.6], [28, -0.6], [27, -9.6], [22.6, -9.6]], 3.4, 0.8);
  // Sight on the left and warning marks.
  w.slab("gunDark", box(6, 9, 10, 14), 2.4, 0.3, {}, [], -2.6).slab("gunBlack", box(3, 12, 13.4, 17.6), 4.2, 0.6, {}, [], -3.4);
  w.slab("blue", box(3.9, 11.1, 14.4, 16.6), 4.5, 0.1, { outline: 0, crease: 0.9 }, [], -3.4);
  for (const f of [14, 18, 22]) { w.slab("gunYellow", [[f, 4], [f + 1.8, 4], [f + 3.6, 8], [f + 1.8, 8]], 10, 0.1, { outline: 1 }); }
  return w.finish();
}

/** Nose of the loaded rocket, sticking out of the tube. */
export const launcherLoad = (ink: number): THREE.Group => warhead(new Workbench(ink), 42, 6, 3.7).finish();

const warhead = (w: Workbench, f: number, y: number, radius: number): Workbench => w
  .tube("gunAccent", f - 3, 5, y, radius, 14)
  .add(new THREE.CylinderGeometry(0.5, radius * 1.02, 9, 14).toNonIndexed().rotateX(-Math.PI / 2).translate(0, y, -(f + 6.5)), "red")
  .tube("white", f + 1, 1.2, y, radius * 1.06, 14, { outline: 1.2, crease: 0 });

/** The rocket in flight, pointing forward with its middle at the origin. */
export function rocketModel(ink: number): THREE.Group {
  const w = warhead(new Workbench(ink), 8, 0, 4).tube("white", -14, 20, 0, 3.2, 14).tube("gunDark", -17, 4, 0, 2.5, 12);
  const fin: [number, number][] = [[-15, 2], [-7, 2], [-12, 8], [-17, 8]];
  const under = fin.map(([f, y]): [number, number] => [f, -y]).reverse();
  w.slab("red", fin, 0.9, 0.2).slab("red", under, 0.9, 0.2);
  for (const side of [-1, 1]) { w.add(new THREE.BoxGeometry(6, 0.9, 6).toNonIndexed().translate(side * 5, 0, 12.5), "red"); }
  return w.finish();
}

/** Small and blue, with a long straight magazine. */
export function smgBody(ink: number): THREE.Group {
  const w = handle(new Workbench(ink));
  w.slab("blue", [[-9, -1], [-9, 6], [-6, 7.8], [18, 7.8], [21, 6], [21, 1], [17, -2], [-6, -2.4]], 4.8, 0.9);
  w.slab("gunDark", [[-6, 7.2], [17, 7.2], [16, 9], [-5, 9]], 2.8, 0.3);
  w.slab("gunBlack", [[3, 2.8], [13, 2.8], [13.6, 4], [13, 5.8], [3, 5.8]], 5.1, 0.15, { outline: 1.4 });
  w.slab("white", [[-7.6, 0.4], [1, 0.4], [1.8, 2], [-7.6, 2]], 5, 0.12, { outline: 1.2 });
  w.tube("gunDark", 20, 4, 4.2, 2.3, 10).tube("gunBlack", 23, 6, 4.2, 1.5, 10);
  w.slab("gunDark", box(5.6, 12.6, -4.6, -1), 4, 0.5);
  // Front grip, folded wire stock, and sights.
  w.slab("gunBlack", [[14.6, -1.2], [19.4, -1.2], [19.6, -9], [15.4, -9.4]], 3.2, 0.8);
  w.slab("gunDark", [[-8, 5.6], [-22, 5.6], [-23, -6], [-20.6, -6.4], [-19.6, 3.4], [-8, 3.4]], 1.8, 0.4);
  w.slab("gunAccent", box(14, 15.4, 8.8, 11), 0.9, 0.15, { outline: 1.3 });
  for (const x of [-0.95, 0.95]) { w.slab("gunBlack", box(-4, -2.4, 8.8, 10.8), 0.9, 0.12, { outline: 1.3 }, [], x); }
  return w.bolts([[-5, 4.6], [17, 4.6]], 2.5).finish();
}

export const smgMagazine = (ink: number): THREE.Group => new Workbench(ink)
  .slab("gunDark", [[6.6, -3], [11.6, -3], [12.4, -20], [7.6, -20.4]], 2.8, 0.5)
  .slab("blue", [[7, -19.6], [13, -19.2], [13, -21.2], [7, -21.6]], 3.5, 0.35).finish();

/** An oversized mallet. The handle runs forward, like the blade of the knife. */
export function hammer(ink: number): THREE.Group {
  const w = new Workbench(ink);
  w.slab("trunk", [[-12, -1.7], [-12, 1.7], [36, 1.5], [36, -1.5]], 3, 0.8);
  for (let f = -9; f < 4; f += 2.8) { w.slab("gunBlack", [[f, -2], [f + 1.3, -2], [f + 1.8, 2], [f + 0.5, 2]], 3.4, 0.2, { outline: 1, crease: 0 }); }
  w.slab("gunYellow", box(-14.4, -11.6, -2.2, 2.2), 3.8, 0.6);
  w.slab("steel", [[28, -8], [28, 8], [43, 8], [43, -8]], 12, 1.6);
  w.slab("orange", [[26.6, 7], [26.6, 13], [44.4, 13], [44.4, 7]], 13.6, 1.5).slab("orange", [[26.6, -13], [26.6, -7], [44.4, -7], [44.4, -13]], 13.6, 1.5);
  return w.slab("gunDark", box(25.4, 28.4, -2.8, 2.8), 5, 0.6).slab("gunYellow", box(42.6, 44.2, -2.4, 2.4), 4.4, 0.5).finish();
}

/** A long curved blade. The handle runs forward, like that of the knife. */
export function katana(ink: number): THREE.Group {
  const w = new Workbench(ink);
  w.slab("steel", [[5, -1.5], [5, 1.5], [24, 2.3], [44, 4.6], [60, 8], [65, 10.6], [62, 6.4], [46, 1.8], [26, -0.9]], 1, 0.35);
  w.slab("blue", [[6, 0.5], [24, 1.2], [44, 3.5], [58, 6.6], [44, 4.3], [24, 2], [6, 1.3]], 1.15, 0.05, { outline: 0, crease: 0.9 });
  w.slab("gunYellow", [[3, -4], [5.2, -4], [5.2, 4], [3, 4]], 7, 0.5);
  w.slab("gunBlack", [[3.4, 1.7], [3.4, -1.7], [-16, -1.9], [-16, 1.5]], 2.6, 0.7);
  for (let f = -14; f < 2; f += 2.8) { w.slab("red", [[f, -2.1], [f + 1.2, -2.1], [f + 2, 1.9], [f + 0.8, 1.9]], 3, 0.15, { outline: 0.9, crease: 0 }); }
  return w.slab("gunYellow", box(-18.4, -15.6, -2.2, 1.9), 3.2, 0.5).finish();
}

/** A white box with a green cross on both faces. */
export function medkit(ink: number): THREE.Group {
  const w = new Workbench(ink);
  w.slab("white", box(-8, 8, -6, 6), 8, 1.3).slab("grenade", box(-8.3, 8.3, -0.6, 0.6), 8.3, 0.2, { outline: 1.2 });
  w.slab("grenade", [[-1.4, -4.4], [1.4, -4.4], [1.4, -1.4], [4.4, -1.4], [4.4, 1.4], [1.4, 1.4], [1.4, 4.4], [-1.4, 4.4], [-1.4, 1.4], [-4.4, 1.4], [-4.4, -1.4], [-1.4, -1.4]], 9, 0.2, { outline: 1.5 });
  return w.slab("gunDark", [[-4, 5.4], [-3, 8.4], [3, 8.4], [4, 5.4], [2.6, 5.4], [2, 7.2], [-2, 7.2], [-2.6, 5.4]], 2, 0.3).finish();
}

/** A can instead of an egg, so that it is never mistaken for the grenade. */
export function smokeModel(ink: number): THREE.Group {
  const can = (radius: number, height: number, y: number) => new THREE.CylinderGeometry(radius, radius, height, 18).toNonIndexed().translate(0, y, 0);
  const w = new Workbench(ink);
  w.add(can(3.7, 11, 0), "white").add(can(3.9, 3, 0.6), "blue", { outline: 1.4, crease: 0 });
  w.add(can(4, 1, 5.4), "gunDark", { outline: 1.4 }).add(can(4, 1, -5.4), "gunDark", { outline: 1.4 });
  w.add(can(1.6, 2.2, 7), "gunDark");
  w.slab("steel", [[-0.8, 8.8], [1.6, 8.8], [4.8, 6], [5.4, 0], [4.5, 0], [3.9, 5.4], [1.2, 7.8], [-0.8, 7.8]], 1.5, 0.2);
  return w.add(new THREE.TorusGeometry(1.5, 0.28, 6, 14).translate(-2.6, 7.6, 0), "gunAccent", { outline: 1.3, crease: 0 }).finish();
}

/** A tall plate with a slit to look through, held by a bar at the origin. Seen from the front, so its outlines run across (x) and up (y). */
export function shield(ink: number): THREE.Group {
  const w = new Workbench(ink);
  const plate = (ramp: RampName, outline: readonly Point[], f: number, depth: number, bevel: number, o?: InkOptions, holes: readonly (readonly Point[])[] = []) =>
    w.add(extrude(outline, depth, bevel, holes).translate(0, 0, -f), ramp, o);
  const slit: Point[] = [[-17, 27], [17, 27], [17, 38], [-17, 38]];
  plate("gunDark", [[-24, -62], [24, -62], [30, -54], [30, 46], [22, 54], [-22, 54], [-30, 46], [-30, -54]], 9, 3, 0.9, {}, [slit]);
  plate("blue", [[-21, -57], [21, -57], [26, -51], [26, 20], [-26, 20], [-26, -51]], 10.6, 2.4, 0.6);
  plate("white", [[-26, -16], [26, 2], [26, 10], [-26, -8]], 11.8, 0.8, 0.15, { outline: 1.4 });
  plate("gunYellow", [[-22, 43], [22, 43], [20, 49], [-20, 49]], 10.8, 1.6, 0.4, { outline: 1.6 });
  for (const [x, y] of [[-27.5, 42], [27.5, 42], [-27.5, -50], [27.5, -50]] as const) {
    w.add(new THREE.CylinderGeometry(1.3, 1.3, 1.4, 8).toNonIndexed().rotateX(Math.PI / 2).translate(x, y, -11), "steel", { outline: 1.1, crease: 0 });
  }
  // The bar behind it, and the two arms that hold the bar.
  w.add(new THREE.CylinderGeometry(1.5, 1.5, 20, 10).toNonIndexed().translate(0, -4, 0), "gunBlack");
  return w.slab("gunDark", box(-1, 8.5, 4, 6.4), 2.6, 0.4).slab("gunDark", box(-1, 8.5, -14.4, -12), 2.6, 0.4).finish();
}
