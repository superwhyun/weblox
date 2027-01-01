export interface Vec3 { x: number; y: number; z: number; }

/** Unit vector for a view angle, using the Three.js convention (yaw 0 looks along -Z). */
export function directionFrom(yaw: number, pitch: number): Vec3 {
  const cp = Math.cos(pitch);
  return { x: -Math.sin(yaw) * cp, y: Math.sin(pitch), z: -Math.cos(yaw) * cp };
}

export const along = (origin: Vec3, dir: Vec3, t: number): Vec3 => ({
  x: origin.x + dir.x * t,
  y: origin.y + dir.y * t,
  z: origin.z + dir.z * t,
});

export const distance = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
