declare module 'nspell' {
  export interface NSpellInstance {
    correct(word: string): boolean;
    suggest(word: string): string[];
    add(word: string, model?: string): NSpellInstance;
    remove(word: string): NSpellInstance;
    spell(word: string): { correct: boolean; forbidden: boolean; warn: boolean };
  }

  function nspell(
    aff: string | Uint8Array,
    dic?: string | Uint8Array
  ): NSpellInstance;

  export default nspell;
}
