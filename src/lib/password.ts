import { randomInt } from "crypto";

// Sans caractères ambigus (0/O, 1/I/L) : facile à dicter au téléphone
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/** Mot de passe temporaire lisible, ex : "K7M3-PX9A" (aléatoire cryptographique). */
export function generateTempPassword(): string {
  const pick = () => ALPHABET[randomInt(ALPHABET.length)];
  const block = () => Array.from({ length: 4 }, pick).join("");
  return `${block()}-${block()}`;
}