export type Provider = 'libre' | 'google' | 'deepl';

export interface TranslatorOptions {
  libreUrl?: string;
  deeplApiKey?: string;
}

export interface Translator {
  translate(text: string, source: string, target: string): Promise<string>;
}

class LibreTranslator implements Translator {
  constructor(private url: string) {}

  async translate(text: string, source: string, target: string): Promise<string> {
    const resp = await fetch(`${this.url}/translate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ q: text, source, target, format: 'text' }),
    });
    if (!resp.ok) {throw new Error(`LibreTranslate error: ${resp.status}`);}
    const data: any = await resp.json();
    return data.translatedText;
  }
}

class GoogleTranslator implements Translator {
  async translate(text: string, source: string, target: string): Promise<string> {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${source}&tl=${target}&dt=t&q=${encodeURIComponent(text)}`;
    const resp = await fetch(url);
    if (!resp.ok) {throw new Error(`Google Translate error: ${resp.status}`);}
    const data: any = await resp.json();
    return data[0].map((seg: any[]) => seg[0]).join('');
  }
}

class DeeplTranslator implements Translator {
  constructor(private apiKey: string, private free: boolean) {}

  async translate(text: string, source: string, target: string): Promise<string> {
    const url = this.free
      ? 'https://api-free.deepl.com/v2/translate'
      : 'https://api.deepl.com/v2/translate';
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        auth_key: this.apiKey,
        text,
        source_lang: source.toUpperCase(),
        target_lang: target.toUpperCase(),
      }),
    });
    if (!resp.ok) {throw new Error(`DeepL error: ${resp.status}`);}
    const data: any = await resp.json();
    return data.translations[0].text;
  }
}

export function createTranslator(provider: Provider, opts?: TranslatorOptions): Translator {
  switch (provider) {
    case 'libre':
      return new LibreTranslator(opts?.libreUrl ?? 'https://libretranslate.com');
    case 'google':
      return new GoogleTranslator();
    case 'deepl':
      return new DeeplTranslator(opts?.deeplApiKey ?? '', true);
  }
}
