import { ApplicationConfig } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { TranslateLoader, TranslationObject, provideTranslateService } from '@ngx-translate/core';
import { Observable, of } from 'rxjs';

import de from '../../../player/src/assets/i18n/de.json';
import el from '../../../player/src/assets/i18n/el.json';
import en from '../../../player/src/assets/i18n/en.json';
import es from '../../../player/src/assets/i18n/es.json';
import fr from '../../../player/src/assets/i18n/fr.json';
import hu from '../../../player/src/assets/i18n/hu.json';
import it from '../../../player/src/assets/i18n/it.json';
import nl from '../../../player/src/assets/i18n/nl.json';
import pl from '../../../player/src/assets/i18n/pl.json';
import pt from '../../../player/src/assets/i18n/pt.json';
import ro from '../../../player/src/assets/i18n/ro.json';
import tr from '../../../player/src/assets/i18n/tr.json';
import uk from '../../../player/src/assets/i18n/uk.json';

/**
 * The player's UI translations, bundled into main.js (no request at runtime).
 * One entry per file in player/src/assets/i18n; scripts/i18n.test.mjs checks
 * that every file is listed and has the same keys and placeholders as en.
 */
export const BUNDLED_TRANSLATIONS: Record<string, TranslationObject> = {
  de, el, en, es, fr, hu, it, nl, pl, pt, ro, tr, uk,
};

/**
 * Bundles the translations instead of fetching assets/i18n/<lang>.json like
 * the demo and the reader: a package opened from disk (file://) cannot fetch.
 * Unknown languages get English.
 */
export class BundledTranslateLoader implements TranslateLoader {
  getTranslation(lang: string): Observable<TranslationObject> {
    const base = (lang || 'en').toLowerCase().split('-')[0];
    return of(BUNDLED_TRANSLATIONS[base] ?? BUNDLED_TRANSLATIONS['en']);
  }
}

export const appConfig: ApplicationConfig = {
  providers: [
    // Only used for the http fallback (panelwave.json); never on file://.
    provideHttpClient(),
    // Explicit loader provider: provideTranslateLoader(Class) mistakes a
    // minified plain class for a factory function in production builds.
    provideTranslateService({ loader: { provide: TranslateLoader, useClass: BundledTranslateLoader } }),
  ],
};
