/**
 * Board names for players who never chose one. Each is an adjective that means "anonymous"
 * plus an animal or object, picked by hashing the player's board id. The id lives in a signed
 * year-long cookie, so the same player sees the same name after a reload, in another tab, and
 * on later days. The name is one of a few thousand and cannot be turned back into the id.
 */

export const NICKNAME_ADJECTIVES = [
  "Anonymous", "Incognito", "Unnamed", "Nameless", "Masked", "Hidden", "Secret", "Mystery",
  "Covert", "Veiled", "Cloaked", "Hooded", "Shadowy", "Unknown", "Untitled", "Unsigned",
  "Unseen", "Faceless", "Disguised", "Undercover", "Private", "Quiet", "Silent", "Stealthy",
  "Elusive", "Enigmatic", "Cryptic", "Phantom", "Ghostly", "Obscure", "Shrouded", "Furtive",
  "Sneaky", "Discreet", "Unmarked", "Untold", "Mysterious", "Clandestine", "Lowkey", "Sly",
  "Unlisted", "Uncredited",
] as const;

export const NICKNAME_NOUNS = [
  "Otter", "Fox", "Badger", "Heron", "Lynx", "Panda", "Koala", "Falcon", "Owl", "Raven",
  "Walrus", "Gecko", "Moose", "Bison", "Puffin", "Squid", "Octopus", "Beaver", "Ferret", "Marmot",
  "Llama", "Yak", "Hedgehog", "Penguin", "Pelican", "Toucan", "Narwhal", "Dolphin", "Tortoise", "Lemur",
  "Meerkat", "Wombat", "Platypus", "Mongoose", "Coyote", "Sparrow", "Finch", "Magpie", "Cricket", "Beetle",
  "Firefly", "Moth", "Comet", "Lantern", "Teapot", "Acorn", "Pebble", "Kettle", "Compass", "Pinecone",
  "Anchor", "Marble", "Feather", "Thimble", "Pretzel", "Waffle", "Muffin", "Pickle", "Biscuit", "Cactus",
  "Mitten", "Button", "Umbrella", "Teacup", "Meteor", "Walnut", "Sprout", "Quill",
] as const;

/** 32-bit FNV-1a with a final mix. Small and stable, the same on the page and in the Worker. */
function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  // A final mix so ids that differ by a character still land far apart.
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35);
  hash ^= hash >>> 16;
  return hash >>> 0;
}

/** The same two-word name for the same seed, every time. */
export function nicknameFor(seed: string): string {
  const adjective = NICKNAME_ADJECTIVES[fnv1a(`adjective:${seed}`) % NICKNAME_ADJECTIVES.length];
  const noun = NICKNAME_NOUNS[fnv1a(`noun:${seed}`) % NICKNAME_NOUNS.length];
  return `${adjective} ${noun}`;
}
