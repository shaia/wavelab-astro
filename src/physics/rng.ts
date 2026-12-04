/**
 * Seeded pseudorandom numbers for every simulation and physics test: sfc32.
 *
 * Matches thermolab-astro's choice (sfc32 over mulberry32, which exhibits statistical bias in
 * long chains). Never use Math.random in anything a test or quoted number depends on.
 */

export type Rng = () => number;

/** Uniform draws on [0, 1) seeded from an integer, using Chris Doty-Humphrey's sfc32. */
export function uniform(seed: number): Rng {
  let a = (seed >>> 0) + 0x9e3779b9;
  let b = Math.imul(a ^ (a >>> 16), 0x85ebca6b) >>> 0;
  let c = Math.imul(b ^ (b >>> 13), 0xc2b2ae35) >>> 0;
  let d = 1;
  const next = (): number => {
    a >>>= 0;
    b >>>= 0;
    c >>>= 0;
    d >>>= 0;
    const t = (a + b) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    d = (d + 1) | 0;
    const r = (t + d) | 0;
    c = (c + r) | 0;
    return (r >>> 0) / 4294967296;
  };
  for (let i = 0; i < 15; i++) next();
  return next;
}

/** Standard normal draw N(0, 1) via Box-Muller from a seeded uniform generator. */
export function gaussian(rng: Rng): () => number {
  let spare: number | null = null;
  return () => {
    if (spare !== null) {
      const v = spare;
      spare = null;
      return v;
    }
    let u = 0;
    while (u === 0) u = rng();
    const v = rng();
    const r = Math.sqrt(-2 * Math.log(u));
    const th = 2 * Math.PI * v;
    spare = r * Math.sin(th);
    return r * Math.cos(th);
  };
}
